"""Đọc XLSX Sapo, xuất hồ sơ đối chiếu. Không kết nối DB, không chứa thông tin khách."""
import argparse
import csv
from collections import defaultdict
from datetime import datetime
from decimal import Decimal
from pathlib import Path

from openpyxl import load_workbook


def number(value):
    return Decimal(str(value or 0))


def extract(rows):
    header = next(rows)
    expected = {1: 'Mã ĐH', 2: 'Ngày chứng từ', 3: 'Chi nhánh', 5: 'Trạng thái đơn hàng',
                9: 'Mã hàng', 10: 'Tên hàng', 17: 'Tổng tiền hàng', 19: 'CK đơn hàng(%)',
                20: 'Khách phải trả', 45: 'Số lượng'}
    if any(header[i] != name for i, name in expected.items()):
        raise ValueError('Tiêu đề file Sapo thay đổi')
    orders = defaultdict(list)
    for r in rows:
        if not r[1]:
            continue
        if (r[3] != 'MINH LONG - LOCKNLOCK CẦN THƠ' or r[5] != 'Hoàn thành'
                or datetime.strptime(r[2], '%d/%m/%Y %H:%M:%S').strftime('%Y-%m') != '2026-11'):
            continue
        orders[r[1]].append(r)

    for code, lines in orders.items():
        payments = [number(r[20]) for r in lines if r[20] is not None]
        fully_returned = all(r[12] is not None and number(r[12]) > 0
                             and number(r[45]) == number(r[12]) for r in lines)
        if not payments and fully_returned:
            payments = [Decimal(0)]
        if len(payments) != 1:
            raise ValueError(f'{code}: số tổng phải trả không duy nhất')
        paid = payments[0]
        gross_lines = sum(number(r[17]) for r in lines)
        unidentified = sum(number(r[17]) for r in lines if not r[9])
        notes = ['thiếu snapshot CRM để ghép đơn']
        if any(not r[9] and number(r[17]) for r in lines):
            notes.append('có dòng chưa phân loại hàng/phí')
        if any(number(r[19]) for r in lines):
            notes.append('có chiết khấu cấp đơn')
        if any(number(r[45]) for r in lines):
            notes.append('có dòng hoàn trả')
        yield {'ma_sapo': code, 'ma_crm': '', 'ngay_chung_tu_sapo': lines[0][2], 'trang_thai_sapo': lines[0][5],
               'khach_phai_tra': paid, 'tong_cot_tien_hang': gross_lines,
               'tien_dong_khong_ma_hang': unidentified, 'subtotal_crm_hien_tai': '',
               'doanh_thu_dung_da_xac_minh': '', 'chenh_lech_da_xac_minh': '',
               'trang_thai_doi_chieu': 'needs_review', 'ly_do': ' | '.join(notes)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workbook', type=Path)
    parser.add_argument('csv', type=Path)
    args = parser.parse_args()
    wb = load_workbook(args.workbook, read_only=True, data_only=True)
    try:
        records = list(extract(iter(wb.active.values)))
    finally:
        wb.close()
    if not records:
        raise ValueError('Không có đơn trong phạm vi')
    with args.csv.open('w', newline='', encoding='utf-8-sig') as out:
        writer = csv.DictWriter(out, fieldnames=records[0].keys())
        writer.writeheader()
        writer.writerows(records)
    positive = [r for r in records if r['khach_phai_tra'] > 0]
    for key in ['khach_phai_tra', 'tong_cot_tien_hang', 'tien_dong_khong_ma_hang']:
        print(key, sum(r[key] for r in positive))
    print('đơn', len(records), 'đơn dương', len(positive), 'needs_review', len(records))


if __name__ == '__main__':
    main()
