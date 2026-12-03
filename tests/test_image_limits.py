"""Small static image-header fixtures; no image decoder or provider calls."""
import struct
import unittest
import zlib

from app.image_limits import image_dimensions


def png_chunk(kind, value):
    return struct.pack(">I", len(value)) + kind + value + struct.pack(">I", zlib.crc32(kind + value))


def png(width=1, height=1, extra=b""):
    return (b"\x89PNG\r\n\x1a\n"
            + png_chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
            + extra + png_chunk(b"IDAT", zlib.compress(b"\x00\x01\x02\x03\xff"))
            + png_chunk(b"IEND", b""))


def jpeg_segment(marker, value):
    return b"\xff" + bytes([marker]) + struct.pack(">H", len(value) + 2) + value


def jpeg_frame(width=1, height=1, marker=0xC0):
    return jpeg_segment(marker, struct.pack(">BHHB", 8, height, width, 3) + b"\x01\x11\x00\x02\x11\x01\x03\x11\x01")


def jpeg(width=1, height=1, marker=0xC0):
    return (b"\xff\xd8" + jpeg_segment(0xE0, b"JFIF\x00") + jpeg_frame(width, height, marker)
            + jpeg_segment(0xDA, b"\x03\x01\x00\x02\x11\x03\x11\x00\x3f\x00") + b"\x01\xff\xd9")


def webp_chunk(kind, value):
    return kind + struct.pack("<I", len(value)) + value + (b"\x00" if len(value) & 1 else b"")


def webp(*chunks):
    payload = b"WEBP" + b"".join(chunks)
    return b"RIFF" + struct.pack("<I", len(payload)) + payload


def vp8(width=1, height=1):
    return webp_chunk(b"VP8 ", b"\x00\x00\x00\x9d\x01\x2a" + struct.pack("<HH", width, height))


def vp8l(width=1, height=1):
    return webp_chunk(b"VP8L", b"\x2f" + struct.pack("<I", width - 1 | (height - 1) << 14))


def vp8x(width=1, height=1, flags=0):
    return webp_chunk(b"VP8X", bytes([flags, 0, 0, 0]) + (width - 1).to_bytes(3, "little") + (height - 1).to_bytes(3, "little"))


class ImageLimitsTests(unittest.TestCase):
    def test_png_accepts_static_image_and_ancillary_metadata(self):
        self.assertEqual(image_dimensions(png(extra=png_chunk(b"tEXt", b"Comment\x00example")), "image/png"), (1, 1))
        self.assertEqual(image_dimensions(memoryview(png(4096, 4096)), "image/png"), (4096, 4096))

    def test_jpeg_accepts_baseline_and_progressive_headers(self):
        for marker in (0xC0, 0xC2):
            self.assertEqual(image_dimensions(jpeg(320, 240, marker), "image/jpeg"), (320, 240))

    def test_webp_accepts_lossy_lossless_and_matching_extended_headers(self):
        for data in (webp(vp8(2, 3)), webp(vp8l(2, 3)), webp(vp8x(2, 3), vp8(2, 3)), webp(vp8x(2, 3, 0x10), vp8l(2, 3))):
            self.assertEqual(image_dimensions(data, "image/webp"), (2, 3))

    def test_dimensions_are_bounded_before_decode(self):
        cases = [(png(0, 1), "image/png"), (png(4097, 1), "image/png"),
                 (jpeg(0, 1), "image/jpeg"), (jpeg(1, 4097), "image/jpeg"),
                 (webp(vp8(0, 1)), "image/webp"), (webp(vp8l(4097, 1)), "image/webp"),
                 (webp(vp8x(4097, 1), vp8(1, 1)), "image/webp")]
        for data, mime in cases:
            with self.subTest(mime=mime), self.assertRaises(ValueError):
                image_dimensions(data, mime)

    def test_truncated_images_and_chunk_lengths_are_rejected(self):
        for data, mime in ((png(), "image/png"), (jpeg(), "image/jpeg"), (webp(vp8l()), "image/webp")):
            for length in (0, 1, 8, len(data) - 1):
                with self.subTest(mime=mime, length=length), self.assertRaises(ValueError):
                    image_dimensions(data[:length], mime)
        for data, mime in ((b"\x89PNG\r\n\x1a\n\xff\xff\xff\xffIHDR" + b"\x00" * 20, "image/png"),
                           (b"\xff\xd8\xff\xe0\xff\xffx", "image/jpeg"),
                           (webp(b"VP8L\xff\xff\xff\xffx"), "image/webp")):
            with self.assertRaises(ValueError):
                image_dimensions(data, mime)

    def test_animated_textures_are_rejected(self):
        for kind in (b"acTL", b"fcTL", b"fdAT"):
            with self.assertRaises(ValueError):
                image_dimensions(png(extra=png_chunk(kind, b"\x00" * 8)), "image/png")
        for data in (webp(vp8x(flags=2), vp8()), webp(webp_chunk(b"ANIM", b"\x00" * 6), vp8()), webp(webp_chunk(b"ANMF", b"\x00" * 16), vp8())):
            with self.assertRaises(ValueError):
                image_dimensions(data, "image/webp")

    def test_repeated_and_conflicting_headers_are_rejected(self):
        for data, mime in ((png(extra=png_chunk(b"IHDR", struct.pack(">IIBBBBB", 2, 3, 8, 6, 0, 0, 0))), "image/png"),
                           (b"\xff\xd8" + jpeg_frame() + jpeg_frame(2, 3) + b"\xff\xd9", "image/jpeg"),
                           (webp(vp8x(2, 3), vp8(1, 1)), "image/webp"),
                           (webp(vp8x(), vp8x(), vp8()), "image/webp"),
                           (webp(vp8(), vp8l()), "image/webp")):
            with self.subTest(mime=mime), self.assertRaises(ValueError):
                image_dimensions(data, mime)

    def test_bad_header_values_and_unsupported_types_are_rejected(self):
        for data, mime in ((b"not-an-image", "image/png"), (png(), "image/gif"),
                           (jpeg(), "image/png"), (webp(webp_chunk(b"VP8L", b"\x2f\x00\x00\x00\xe0")), "image/webp"),
                           (webp(vp8x(flags=1), vp8()), "image/webp"),
                           (b"\xff\xd8" + jpeg_frame() + jpeg_segment(0xDA, b"") + b"\xff\xd9", "image/jpeg")):
            with self.subTest(mime=mime), self.assertRaises(ValueError):
                image_dimensions(data, mime)
        for data, mime in (("not bytes", "image/png"), (png(), []), (memoryview(png())[::2], "image/png")):
            with self.assertRaises(ValueError):
                image_dimensions(data, mime)


if __name__ == "__main__":
    unittest.main()
