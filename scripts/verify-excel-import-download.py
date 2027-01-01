"""Read browser-downloaded TestKit ZIPs using zipfile, openpyxl and source XML.

Run with Python 3 and openpyxl, for example:
    python3 scripts/verify-excel-import-download.py --scenario department /path/testkit-import.zip

For several scenarios, pass a directory containing <scenario>/testkit-import.zip
folders, optionally grouped by browser. The checked-in answers are the main
reviewer's hand-calculated matrix. This script never reads TestKit's generator.
"""

import argparse
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import posixpath
import sys
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile

from openpyxl import load_workbook
from openpyxl.utils.cell import coordinate_to_tuple, get_column_letter


MAIN = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
HEADER = ["编号", "文件名", "测试场景", "修改单元格", "原值", "新值", "预期", "原因", "实际结果", "备注"]
EMPTY_LABEL = "（空单元格）"
EXPECTED = Path(__file__).resolve().parents[1] / "examples/excel-import/export/manual-expected.json"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def compare(actual, expected, context):
    if isinstance(expected, str):
        correct = isinstance(actual, str) and actual == expected
    elif type(expected) in (int, float):
        correct = type(actual) in (int, float) and actual == expected
    else:
        correct = actual is None and expected is None
    require(correct, f"{context}: expected {expected!r} ({type(expected).__name__}); got {actual!r} ({type(actual).__name__})")


def validate_zip(archive, label):
    names = archive.namelist()
    require(len(names) == len(set(names)), f"{label}: repeated ZIP paths")
    bad = archive.testzip()
    require(bad is None, f"{label}: invalid CRC for {bad!r}")


def source_cells(data, label):
    """Read the one worksheet's actual XML, including omitted and empty cells."""
    with ZipFile(BytesIO(data)) as archive:
        validate_zip(archive, label)
        part = "xl/workbook.xml"
        root = ElementTree.fromstring(archive.read(part))
        worksheets = root.findall(f"{MAIN}sheets/{MAIN}sheet")
        require(len(worksheets) == 1, f"{label}: expected one worksheet in package XML")
        relationships = ElementTree.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
        targets = {rel.attrib["Id"]: rel.attrib["Target"] for rel in relationships}
        target = targets[worksheets[0].attrib[f"{REL}id"]]
        target = posixpath.normpath(posixpath.join(posixpath.dirname(part), target)).lstrip("/")
        sheet = ElementTree.fromstring(archive.read(target))
        require(not sheet.findall(f".//{MAIN}f"), f"{label}: raw XML contains a formula")
        require(not sheet.findall(f".//{MAIN}hyperlink"), f"{label}: raw XML contains a hyperlink")
        for name in archive.namelist():
            if name.endswith(".rels"):
                links = ElementTree.fromstring(archive.read(name))
                require(
                    not any(rel.attrib.get("Type", "").endswith("/hyperlink") for rel in links),
                    f"{label}: raw ZIP contains a hyperlink relationship",
                )
        cells = sheet.findall(f"{MAIN}sheetData/{MAIN}row/{MAIN}c")
        by_address = {cell.attrib["r"]: cell for cell in cells}
        require(len(cells) == len(by_address), f"{label}: repeated worksheet cell addresses")
        return by_address


def read_sheet(data, expected_name, label):
    raw = source_cells(data, label)
    workbook = load_workbook(BytesIO(data), data_only=False, read_only=False)
    require(workbook.sheetnames == [expected_name], f"{label}: expected a single sheet named {expected_name!r}, got {workbook.sheetnames!r}")
    return workbook, workbook[expected_name], raw


def check_cells(sheet, raw, expected_rows, label):
    width = len(expected_rows[0])
    for address in raw:
        row, column = coordinate_to_tuple(address)
        require(row <= len(expected_rows) and column <= width, f"{label}: unexpected cell {address}")
    for row_index, expected_row in enumerate(expected_rows, start=1):
        require(len(expected_row) == width, f"{label}: inconsistent expected row width")
        for index, value in enumerate(expected_row, start=1):
            cell = sheet.cell(row_index, index)
            coordinate = f"{get_column_letter(index)}{row_index}"
            context = f"{label}!{coordinate}"
            xml_cell = raw.get(coordinate)
            require(cell.data_type != "f" and cell.hyperlink is None, f"{context}: formula or hyperlink")
            compare(cell.value, value, context)
            if isinstance(value, str):
                require(cell.data_type == "s", f"{context}: expected text cell, got {cell.data_type}")
                require(
                    xml_cell is not None and xml_cell.attrib.get("t") in ("s", "str", "inlineStr"),
                    f"{context}: text cell is absent or was not written as text in the XML",
                )
            elif type(value) in (int, float):
                require(cell.data_type == "n", f"{context}: expected numeric cell, got {cell.data_type}")
            elif xml_cell is not None:
                require(
                    xml_cell.find(f"{MAIN}v") is None and xml_cell.find(f"{MAIN}is") is None,
                    f"{context}: expected a truly empty cell in the XML",
                )


def positions_for(value, minimum, maximum):
    """Independent BVA location list for an already hand-specified integer."""
    return [label for candidate, label in [
        (minimum - 1, "下限前一位"), (minimum, "下限"), (minimum + 1, "下限后一位"),
        (maximum - 1, "上限前一位"), (maximum, "上限"), (maximum + 1, "上限后一位"),
    ] if candidate == value]


def expected_checklist_row(matrix, case):
    address = case["address"]
    if address is None:
        return [case["id"], case["id"] + ".xlsx", "基准", None, None, None, "应通过"]
    _, column = coordinate_to_tuple(address)
    header = matrix["headers"][column - 1]
    value = case["value"]
    scenario = "必填校验" if value is None else "小数类型" if isinstance(value, float) and not value.is_integer() else "整数边界"
    original_text = EMPTY_LABEL if case["original"] is None else case["original"]
    new_text = EMPTY_LABEL if value is None else value
    expected = "应通过" if case["accepted"] else "应拒绝"
    return [case["id"], case["id"] + ".xlsx", f"{header} · {scenario}", address, original_text, new_text, expected]


def check_reason(matrix, case, reason, label):
    # Use the independent rule inputs and hand-specified changed value, not
    # strings from a product-generated preview.
    require(isinstance(reason, str) and reason.strip(), f"{label}: reason is missing or not text")
    lines = reason.splitlines()
    address = case["address"]
    value = case["value"]
    if address is None:
        require("基准" in lines[0] and "校验" in lines[0], f"{label}: no baseline reason")
        for column, original in enumerate(matrix["base"], start=1):
            address = get_column_letter(column) + "2"
            rule = matrix["rules"].get(address)
            if not isinstance(rule, list) or type(original) not in (int, float):
                continue
            locations = positions_for(original, *rule[:2])
            if locations:
                expected = f"{address} {matrix['headers'][column - 1]}：{'、'.join(locations)}"
                require(expected in lines, f"{label}: missing baseline location {expected!r}")
        return
    if value is None:
        require(address in lines[0] and "必填" in lines[0], f"{label}: missing location or required rule")
        locations = ["必填"]
    elif isinstance(value, float) and not value.is_integer():
        require("范围内" in lines[0] and "整数" in lines[0], f"{label}: missing fractional negative case reason")
        locations = ["范围内小数"]
    else:
        minimum, maximum, _ = matrix["rules"][address]
        if value < minimum:
            require(str(minimum) in lines[0] and any(word in lines[0] for word in ("小于下限", "低于下限")), f"{label}: missing lower-limit reason")
        elif value > maximum:
            require(str(maximum) in lines[0] and "大于上限" in lines[0], f"{label}: missing upper-limit reason")
        else:
            require(any(word in lines[0] for word in ("等于下限", "等于上限", "之间")), f"{label}: missing in-range reason")
        locations = positions_for(value, minimum, maximum)
    require(f"位置：{'、'.join(locations)}" in lines, f"{label}: incorrect or incomplete boundary positions")
    if all(field is None for field in case["row"]):
        require("全为空" in reason and "跳过" in reason, f"{label}: missing all-empty row notice")


def check_checklist(data, matrix):
    label = "checklist.xlsx"
    workbook, sheet, raw = read_sheet(data, "Checklist", label)
    try:
        expected_rows = [HEADER]
        for index, case in enumerate(matrix["cases"], start=2):
            reason = sheet.cell(index, 8).value
            check_reason(matrix, case, reason, f"{label}!H{index} ({case['id']})")
            expected_rows.append([*expected_checklist_row(matrix, case), reason, None, None])
        check_cells(sheet, raw, expected_rows, label)
    finally:
        workbook.close()


def verify_download(path, matrix):
    package = path.read_bytes()
    with ZipFile(BytesIO(package)) as archive:
        validate_zip(archive, path)
        members = {item.filename: item for item in archive.infolist() if not item.is_dir()}
        expected_paths = {"checklist.xlsx", *(f"cases/{case['id']}.xlsx" for case in matrix["cases"])}
        require(set(members) == expected_paths, f"unexpected ZIP file set: extra={set(members) - expected_paths} missing={expected_paths - set(members)}")
        require(all(item.filename == "cases/" for item in archive.infolist() if item.is_dir()), "unexpected ZIP directory")
        require(all(item.file_size > 0 for item in members.values()), "ZIP member has zero bytes")
        for case in matrix["cases"]:
            name = f"cases/{case['id']}.xlsx"
            workbook, sheet, raw = read_sheet(archive.read(name), matrix["sheet"], name)
            try:
                expected_rows = [matrix["headers"], case["row"]]
                check_cells(sheet, raw, expected_rows, name)
                changed = [
                    get_column_letter(index) + "2"
                    for index, reference in enumerate(matrix["base"], start=1)
                    if excel_value_signature(sheet.cell(2, index).value) != excel_value_signature(reference)
                ]
                expected_changed = [case["address"]] if case["address"] else []
                require(changed == expected_changed, f"{name}: wrong changed addresses {changed!r}, expected {expected_changed!r}")
            finally:
                workbook.close()
        check_checklist(archive.read("checklist.xlsx"), matrix)
    return {
        "scenario": matrix["key"], "path": str(path), "sha256": sha256(package).hexdigest(),
        "zipBytes": len(package), "members": len(expected_paths),
        "workbookBytes": sum(item.file_size for item in members.values()), "cases": len(matrix["cases"]),
    }


def excel_value_signature(value):
    """Python int and float both represent Excel's numeric type."""
    return ("number", value) if type(value) in (int, float) else (type(value).__name__, value)


def resolve_downloads(paths):
    for path in paths:
        if path.is_dir():
            yield from sorted(path.rglob("testkit-import.zip"))
        else:
            yield path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("downloads", type=Path, nargs="+")
    parser.add_argument("--scenario", help="Hand-matrix key. Defaults to the parent directory name of each ZIP.")
    parser.add_argument("--expected", type=Path, default=EXPECTED)
    args = parser.parse_args()
    expected = {matrix["key"]: matrix for matrix in json.loads(args.expected.read_text(encoding="utf-8"))}
    try:
        downloads = list(resolve_downloads(args.downloads))
        require(downloads, "no download ZIPs found")
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")

    passes = 0
    for path in downloads:
        key = args.scenario or path.parent.name
        try:
            require(key in expected, f"unknown expected matrix {key!r}, available {sorted(expected)}")
            print("PASS", json.dumps(verify_download(path, expected[key]), ensure_ascii=False, sort_keys=True))
            passes += 1
        except (OSError, ValueError, KeyError, BadZipFile, ElementTree.ParseError) as error:
            print(f"FAIL {path}: {error}", file=sys.stderr)
    print(f"{passes}/{len(downloads)} ZIP downloads verified")
    return int(passes != len(downloads))


if __name__ == "__main__":
    sys.exit(main())
