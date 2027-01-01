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


def test_wrapped_wr_two_lines_and_missing_wr_marked_suspect():
    boxes = [
        _box("GUIA", 80, 340, 160, 365),
        _box("OBSERVACION", 430, 340, 600, 365),
        _box("WR", 900, 340, 960, 365),
        _box("AMX000010840", 80, 410, 230, 435),
        _box("WR000486571-WR0004864", 820, 405, 1080, 430),
        _box("60", 930, 435, 970, 460),
        _box("AMX000010841", 80, 480, 230, 505),
    ]
    parsed = parse_page_table_from_boxes(boxes, img_width=1200, img_height=1800, page_num=1, is_first_page=True)
    rows = parsed["rows"]
    assert len(rows) == 2
    assert rows[0]["wrs"] == ["WR000486571", "WR000486460"]
    assert rows[1]["guia"] == "AMX000010841"
    assert rows[1]["wrs"] == []
    assert rows[1]["dudoso"] is True
    assert parsed["suspect_count"] >= 1


def test_header_does_not_steal_paquetes_for_guias():
    boxes = [
        _box("FECHA DE VUELO", 900, 40, 1060, 65),
        _box("22-10", 950, 72, 1010, 95),
        _box("# GUIAS", 160, 150, 250, 175),
        _box("111", 440, 142, 485, 167),
        _box("# PAQUETES EMBARCADOS", 110, 185, 340, 210),
        _box("113", 440, 178, 485, 203),
    ]
    header, _ = parse_header_from_boxes(boxes, img_height=1800, modalidad_omr="OFICINA")
    assert header["guias_declaradas"] == 111
    assert header["paquetes_declarados"] == 113


def test_reconciler_counts_unique_guias():
    rows = [
        {"guia": "AMX000011651", "wrs": ["WR000489001"], "pagina": 1},
        {"guia": "AMX000011651", "wrs": ["WR000489002"], "pagina": 1},
        {"guia": "AMX000011652", "wrs": ["WR000489003"], "pagina": 1},
    ]
    cuadre = reconcile_manifest({"guias_declaradas": 2, "paquetes_declarados": 3}, rows)
    assert cuadre["totales"]["guias_extraidas"] == 2
    assert cuadre["cuadre_perfecto"] is True


def test_inline_split_wr_and_structural_rescue_triggers():
    # Inline wrapped WR separated by space on the same line (real 000021 p2 AMX000010899 case)
    wrs, suspect = extract_wrs_from_text("WR000486352-WR0004865 23")
    assert wrs == ["WR000486352", "WR000486523"], wrs
    assert suspect is False

    # Same case through full table parser (no bogus WR000004865)
    boxes = [
        _box("AMX000010899", 262, 1156, 423, 1190, 1.0),
        _box("WR000486352-WR0004865", 927, 1138, 1205, 1173, 0.999),
        _box("23", 1047, 1166, 1083, 1196, 1.0),
    ]
    res = parse_page_table_from_boxes(boxes, 1606, 2290, page_num=2, is_first_page=False)
    assert len(res["rows"]) == 1
    assert res["rows"][0]["wrs"] == ["WR000486352", "WR000486523"], res["rows"]
    assert res["needs_ai_rescue"] is False

    # High-confidence page with 1 shifted orphan WR + 1 AMX missing WR MUST trigger AI rescue
    shifted_boxes = [
        _box("WR000490665", 1000, 256, 1205, 291, 1.0),
        _box("AMX000011821", 274, 292, 489, 332, 1.0),
        _box("AMX000011822", 274, 338, 490, 376, 1.0),
        _box("WR000490645", 999, 334, 1207, 372, 1.0),
    ]
    res_shifted = parse_page_table_from_boxes(shifted_boxes, 1606, 2290, page_num=6, is_first_page=False)
    assert res_shifted["needs_ai_rescue"] is True, res_shifted
    assert res_shifted["suspect_count"] >= 2, res_shifted

    # Horizontal border bucketing keeps multi-line WR cells attached to the exact AMX row (000023 p7)
    p7_boxes = [
        _box("AMX000011873", 248, 552, 460, 586, 1.0),
        _box("WR000491062", 978, 552, 1180, 586, 1.0),
        _box("WR000491012-", 974, 595, 1190, 628, 1.0),
        _box("AMX000011874", 248, 629, 460, 663, 1.0),
        _box("WR000490864", 975, 630, 1180, 664, 1.0),
        _box("WR000490560/", 972, 673, 1190, 706, 1.0),
        _box("AMX000011875", 246, 710, 460, 744, 1.0),
        _box("WR000490354", 972, 710, 1180, 744, 1.0),
    ]
    res_p7 = parse_page_table_from_boxes(
        p7_boxes,
        1606,
        2290,
        page_num=7,
        is_first_page=False,
        row_dividers=[504.5, 548.0, 591.0, 669.0, 748.0],
    )
    assert [(r["guia"], r["wrs"]) for r in res_p7["rows"]] == [
        ("AMX000011873", ["WR000491062"]),
        ("AMX000011874", ["WR000491012", "WR000490864"]),
        ("AMX000011875", ["WR000490560", "WR000490354"]),
    ], res_p7["rows"]
    assert res_p7["needs_ai_rescue"] is False


if __name__ == "__main__":
    test_canonical_wr_and_amx()
    test_extract_multiple_wrs()
    test_header_reads_paquetes_entregados_and_blank_guias()
    test_solo_wr_manifest_no_key_collision()
    test_duplicate_wr_detection()
    test_wrapped_wr_two_lines_and_missing_wr_marked_suspect()
    test_header_does_not_steal_paquetes_for_guias()
    test_reconciler_counts_unique_guias()
    test_inline_split_wr_and_structural_rescue_triggers()
    print("ALL ENGINE CORE TESTS PASSED")
