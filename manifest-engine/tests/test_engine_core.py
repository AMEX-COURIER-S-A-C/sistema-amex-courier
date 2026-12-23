import sys
from pathlib import Path

ENGINE_DIR = Path(__file__).resolve().parents[1]
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

from parser import (
    canonical_amx,
    canonical_wr,
    extract_wrs_from_text,
    parse_header_from_boxes,
    parse_page_table_from_boxes,
)
from reconciler import detect_duplicate_wrs, reconcile_manifest


def _box(text: str, x1: float, y1: float, x2: float, y2: float, conf: float = 0.97):
    return {
        "text": text,
        "confidence": conf,
        "x_min": x1,
        "y_min": y1,
        "x_max": x2,
        "y_max": y2,
        "x_center": (x1 + x2) / 2.0,
        "y_center": (y1 + y2) / 2.0,
    }


def test_canonical_wr_and_amx():
    assert canonical_wr("WR000519864") == "WR000519864"
    assert canonical_wr("WR00519864") == "WR000519864"
    assert canonical_wr("R000519864") == "WR000519864"
    assert canonical_wr("WR00051986O") == "WR000519860"
    assert canonical_wr("WR00051986I") == "WR000519861"
    assert canonical_amx("AMX000010901") == "AMX000010901"
    assert canonical_amx("amx 00001090I") == "AMX000010901"


def test_extract_multiple_wrs():
    wrs, suspect = extract_wrs_from_text("WR000486257 / WR000486258")
    assert wrs == ["WR000486257", "WR000486258"]
    assert suspect is False


def test_header_reads_paquetes_entregados_and_blank_guias():
    boxes = [
        _box("FECHA DE VUELO:", 50, 40, 220, 65),
        _box("23-12", 240, 40, 310, 65),
        _box("CLIENTE:", 50, 80, 150, 105),
        _box("AMEX", 170, 80, 250, 105),
        _box("# GUIAS:", 50, 130, 140, 155),
        _box("# PAQUETES ENTREGADOS:", 50, 175, 290, 200),
        _box("731", 310, 175, 360, 200),
    ]
    header, conf = parse_header_from_boxes(boxes, img_height=1800, modalidad_omr="OFICINA")
    assert header["fecha_vuelo"] == "23-12"
    assert header["cliente"] == "AMEX"
    assert header["modalidad"] == "OFICINA"
    assert header["guias_declaradas"] == 0
    assert header["paquetes_declarados"] == 731
    assert conf >= 0.9


def test_solo_wr_manifest_no_key_collision():
    boxes = [
        _box("GUIA", 80, 340, 160, 365),
        _box("OBSERVACION", 430, 340, 600, 365),
        _box("WR", 900, 340, 960, 365),
        _box("WR000519864", 860, 410, 1050, 435),
        _box("WR000519865", 860, 455, 1050, 480),
        _box("WR000519866", 860, 500, 1050, 525),
    ]
    parsed = parse_page_table_from_boxes(
        boxes=boxes,
        img_width=1200,
        img_height=1800,
        page_num=1,
        is_first_page=True,
    )
    assert len(parsed["rows"]) == 3
    assert [r["wrs"] for r in parsed["rows"]] == [["WR000519864"], ["WR000519865"], ["WR000519866"]]
    assert all(r["guia"] == "" for r in parsed["rows"])

    cuadre = reconcile_manifest(
        {"guias_declaradas": 0, "paquetes_declarados": 3},
        parsed["rows"],
    )
    assert cuadre["cuadre_perfecto"] is True
    assert cuadre["sin_guias"] is True
    assert cuadre["totales"]["paquetes_extraidos"] == 3


def test_duplicate_wr_detection():
    rows = [
        {"guia": "", "wrs": ["WR000519864"], "pagina": 1},
        {"guia": "", "wrs": ["WR000519865"], "pagina": 1},
        {"guia": "", "wrs": ["WR000519864"], "pagina": 4},
    ]
    dups = detect_duplicate_wrs(rows)
    assert len(dups) == 1
    assert dups[0]["wr"] == "WR000519864"
    assert dups[0]["veces"] == 2
    assert dups[0]["paginas"] == [1, 4]


if __name__ == "__main__":
    test_canonical_wr_and_amx()
    test_extract_multiple_wrs()
    test_header_reads_paquetes_entregados_and_blank_guias()
    test_solo_wr_manifest_no_key_collision()
    test_duplicate_wr_detection()
    print("ALL ENGINE CORE TESTS PASSED")
