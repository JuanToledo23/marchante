import logging

from app.main import MaskCajaToken


def access_record(path: str) -> logging.LogRecord:
    # Same shape as uvicorn's access log call.
    return logging.LogRecord(
        "uvicorn.access", logging.INFO, __file__, 1, '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:5000", "GET", path, "1.1", 200), None,
    )


def test_access_log_masks_the_caja_token():
    token = "Zk3n_VQ1d8xY2pT0a9LmQw"
    for path in (f"/caja/{token}", f"/api/caja/{token}/events?after=3", f"/api/caja/{token}/payments"):
        record = access_record(path)
        assert MaskCajaToken().filter(record) is True
        message = record.getMessage()
        assert token not in message
        assert "/caja/***" in message


def test_access_log_keeps_other_paths():
    record = access_record("/qr/pubTEST1")
    MaskCajaToken().filter(record)
    assert "/qr/pubTEST1" in record.getMessage()


def test_filter_is_installed_on_uvicorn_access_logger():
    assert any(isinstance(f, MaskCajaToken) for f in logging.getLogger("uvicorn.access").filters)
