"""Bound image dimensions before decode; this is a header preflight, not a codec."""

MAX_DIMENSION = 4096
MAX_PIXELS = 16 * 1024 * 1024


def _bounded(width: int, height: int) -> tuple[int, int]:
    if not (1 <= width <= MAX_DIMENSION and 1 <= height <= MAX_DIMENSION) or width * height > MAX_PIXELS:
        raise ValueError("Image dimensions exceed the texture budget.")
    return width, height


def _png(data: memoryview) -> tuple[int, int]:
    if bytes(data[:8]) != b"\x89PNG\r\n\x1a\n":
        raise ValueError("Invalid PNG signature.")
    offset, dimensions, has_data = 8, None, False
    while offset + 12 <= len(data):
        size = int.from_bytes(data[offset:offset + 4], "big")
        kind = bytes(data[offset + 4:offset + 8])
        end = offset + 12 + size
        if end > len(data):
            raise ValueError("Truncated PNG chunk.")
        payload = data[offset + 8:end - 4]
        if kind in {b"acTL", b"fcTL", b"fdAT"}:
            raise ValueError("Animated textures are not supported.")
        if kind == b"IHDR":
            if dimensions is not None or offset != 8 or size != 13:
                raise ValueError("Invalid or repeated PNG image header.")
            dimensions = _bounded(int.from_bytes(payload[:4], "big"), int.from_bytes(payload[4:8], "big"))
            depths = {0: {1, 2, 4, 8, 16}, 2: {8, 16}, 3: {1, 2, 4, 8}, 4: {8, 16}, 6: {8, 16}}
            if payload[8] not in depths.get(payload[9], set()) or payload[10] or payload[11] or payload[12] not in {0, 1}:
                raise ValueError("Unsupported PNG image header.")
        elif dimensions is None:
            raise ValueError("PNG must start with its image header.")
        elif kind == b"IDAT":
            has_data = has_data or size > 0
        elif kind == b"IEND":
            if size or end != len(data) or not has_data:
                raise ValueError("Invalid PNG end or missing image data.")
            return dimensions
        offset = end
    raise ValueError("Incomplete PNG image.")


def _jpeg(data: memoryview) -> tuple[int, int]:
    if bytes(data[:2]) != b"\xff\xd8":
        raise ValueError("Invalid JPEG signature.")
    offset, dimensions = 2, None
    frame_markers = {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}
    while offset < len(data):
        if data[offset] != 0xFF:
            raise ValueError("Invalid JPEG marker.")
        while offset < len(data) and data[offset] == 0xFF:
            offset += 1
        if offset == len(data):
            break
        marker = data[offset]
        offset += 1
        if marker == 0xD9:
            if dimensions is not None and offset == len(data):
                return dimensions
            raise ValueError("Invalid JPEG end.")
        if marker in {0, 0xD8, 1, *range(0xD0, 0xD8)} or offset + 2 > len(data):
            raise ValueError("Invalid JPEG marker or truncated segment.")
        size = int.from_bytes(data[offset:offset + 2], "big")
        end = offset + size
        if size < 2 or end > len(data):
            raise ValueError("Truncated JPEG segment.")
        if marker in frame_markers:
            if dimensions is not None or marker not in {0xC0, 0xC1, 0xC2} or size < 8:
                raise ValueError("Unsupported or repeated JPEG frame header.")
            components = data[offset + 7]
            if data[offset + 2] != 8 or components not in {1, 3, 4} or size != 8 + 3 * components:
                raise ValueError("Unsupported JPEG frame header.")
            dimensions = _bounded(int.from_bytes(data[offset + 5:offset + 7], "big"), int.from_bytes(data[offset + 3:offset + 5], "big"))
        if marker == 0xDA:
            # Entropy-coded scan bytes are deliberately left to the image codec.
            if size < 6 or data[offset + 2] not in {1, 2, 3, 4} or size != 6 + 2 * data[offset + 2]:
                raise ValueError("Invalid JPEG scan header.")
            if dimensions is None or end + 2 > len(data) or bytes(data[-2:]) != b"\xff\xd9":
                raise ValueError("Incomplete JPEG scan.")
            return dimensions
        offset = end
    raise ValueError("Incomplete JPEG image.")


def _webp(data: memoryview) -> tuple[int, int]:
    if len(data) < 20 or bytes(data[:4]) != b"RIFF" or bytes(data[8:12]) != b"WEBP" or int.from_bytes(data[4:8], "little") != len(data) - 8:
        raise ValueError("Invalid WebP container.")
    offset, canvas, frame = 12, None, None
    while offset + 8 <= len(data):
        kind = bytes(data[offset:offset + 4])
        size = int.from_bytes(data[offset + 4:offset + 8], "little")
        end = offset + 8 + size
        if end + (size & 1) > len(data):
            raise ValueError("Truncated WebP chunk.")
        payload = data[offset + 8:end]
        if kind in {b"ANIM", b"ANMF"}:
            raise ValueError("Animated textures are not supported.")
        if kind == b"VP8X":
            if canvas is not None or offset != 12 or size != 10 or payload[0] & 0xC3 or any(payload[1:4]):
                raise ValueError("Unsupported, animated, or repeated WebP header.")
            canvas = _bounded(1 + int.from_bytes(payload[4:7], "little"), 1 + int.from_bytes(payload[7:10], "little"))
        elif kind in {b"VP8 ", b"VP8L"}:
            if frame is not None:
                raise ValueError("Repeated WebP frame header.")
            if kind == b"VP8 ":
                if size < 10 or payload[0] & 1 or bytes(payload[3:6]) != b"\x9d\x01\x2a":
                    raise ValueError("Invalid WebP lossy frame.")
                frame = _bounded(int.from_bytes(payload[6:8], "little") & 0x3FFF, int.from_bytes(payload[8:10], "little") & 0x3FFF)
            else:
                if size < 5 or payload[0] != 0x2F or payload[4] & 0xE0:
                    raise ValueError("Invalid WebP lossless frame.")
                bits = int.from_bytes(payload[1:5], "little")
                frame = _bounded((bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1)
        offset = end + (size & 1)
    if offset != len(data) or frame is None or canvas is not None and canvas != frame:
        raise ValueError("Missing or inconsistent WebP frame.")
    return frame


def image_dimensions(data: bytes | memoryview, mime: str) -> tuple[int, int]:
    """Return bounded static PNG/JPEG/WebP dimensions without decoding pixels."""
    if not isinstance(mime, str):
        raise ValueError("Unsupported image type.")
    try:
        view = memoryview(data).cast("B")
    except (TypeError, ValueError) as error:
        raise ValueError("Invalid image bytes.") from error
    parser = {"image/png": _png, "image/jpeg": _jpeg, "image/webp": _webp}.get(mime)
    if parser is None:
        raise ValueError("Unsupported image type.")
    return parser(view)
