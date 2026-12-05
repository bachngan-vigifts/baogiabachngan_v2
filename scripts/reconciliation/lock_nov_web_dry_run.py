"""Read-only second pass on the November Lock audit. No DB or CRM credentials.
Input: evidence directory from the order-level audit. Output: CSV on stdout.
Requires openpyxl. Never import the output into sales_orders.
"""
import csv
import json
import sys
from collections import Counter, defaultdict
from datetime import datetime
from zoneinfo import ZoneInfo
from decimal import Decimal
from pathlib import Path

from openpyxl import load_workbook


def indexed(rows, key):
    result = {}
    for row in rows:
        value = row[key]
        if value in result:
            raise ValueError(f'Duplicate {key}')
        result[value] = row
    return result


def sku(value):
    return str(value or '').strip().upper()


def candidate_lines_disjoint(excel_items, web_items, counted_skus):
    # An overlap is only reason to review; a matching SKU alone never links orders.
    return bool(excel_items) and excel_items == web_items and all(
        code and qty > 0 and net >= 0 and code not in counted_skus
        for code, qty, net in excel_items
    )


def report(folder):
    def data(name):
        return json.loads((folder / name).read_text())

    def table(name):
        with (folder / name).open(encoding='utf-8-sig') as stream:
            return list(csv.DictReader(stream))

    counted = indexed(data('counted373-sku.json'), 'order_no')
    if len(counted) != 373 or any(not r['items'] or r['missing_sku'] or len(r['items']) != r['n']
                                 for r in counted.values()):
        raise ValueError('Incomplete baseline, refresh the November audit')
    counted_skus = {sku(code) for row in counted.values() for code, _ in row['items']}
    if '' in counted_skus:
        raise ValueError('Counted line without SKU')
    evidence = indexed(data('web119-evidence.json'), 'external_id')
    aliases = indexed(data('web119-alias.json'), 'ext')
    details = indexed(data('web12-lines.json'), 'external_id')
    workbook = load_workbook(folder / 'ledger.xlsx', read_only=True, data_only=True)
    lines = defaultdict(list)
    order = None
    for row in workbook.active.values:
        if row[1]:
            order = row[1]
        if order:
            lines[order].append(row)
    workbook.close()
    with (folder / 'web.ndjson').open() as stream:
        source = {(v['external_id'],v['ghn_order_code']):v for v in map(json.loads,stream)}
    rows = []
    for entry in table('doi-chieu-537.csv'):
        if entry['phan_loai'] != 'khớp danh tính Web, cần loại trùng POS/CRM':
            continue
        key=entry['ma_web']
        web=evidence[key]
        src=source[key,entry['ma_ghn']]
        original=lines[entry['ma_sapo']]
        goods=[l for l in original if sku(l[9])]
        net=sum(Decimal(str(l[17])) for l in goods if l[17] is not None and l[17]!='')
        tax=sum(Decimal(str(l[18] or 0))*Decimal(str(l[12])) for l in goods)
        diff=Decimal(entry['tien_hang_web_tham_chieu'])-net
        if abs(diff)<=1:
            group='Khớp tiền hàng trong 1 đồng'
            if key not in details:
                raise ValueError('Missing candidate line evidence')
        elif abs(diff-tax)<=1:
            group='Chênh khớp số thuế hàng trong Excel trong 1 đồng'
        elif Decimal(str(web['discount'])):
            group='Còn chênh sau so thuế; Web có chiết khấu'
        else:
            group='Còn chênh sau so thuế; Web không ghi chiết khấu'
        timestamp = datetime.fromisoformat(src['ordered_at'].replace('Z','+00:00'))
        if timestamp.tzinfo is None:
            raise ValueError('Order timestamp without timezone')
        order_day = timestamp.astimezone(ZoneInfo('Asia/Ho_Chi_Minh')).date().isoformat()
        return_qty = [l[45] for l in original]
        return_amount = [l[47] for l in original]
        adjustments = [l[19] for l in original]
        def known_sum(values):
            if not values or any(v is None or v == '' for v in values):
                return ''
            return sum(Decimal(str(v)) for v in values)
        rows.append(dict(ma_excel=entry['ma_sapo'],ma_web=key,ma_ghn=entry['ma_ghn'],
                         id_nguon_web=src['id'],id_sapo=src['sapo_order_id'],ma_sapo_nguon=src.get('sapo_order_code',''),ngay_don_vn=order_day,
                         ngay_giao_xac_minh='',tien_tham_khao_ung_vien='',
                         trang_thai_web=web['status'],trang_thai_ghn=web['ghn_status'],
                         tien_dong_sku_excel=net,tien_hang_web=entry['tien_hang_web_tham_chieu'],
                         chenh_web_tru_excel=diff,thue_hang_excel=tax,
                         phi_va_dong_khong_sku_excel=entry['tien_dong_khong_ma_hang'],
                         ship_web=web['shipping'],chiet_khau_web=web['discount'],
                         sl_tra_excel=known_sum(return_qty),tien_hoan_excel=known_sum(return_amount),
                         chiet_khau_cap_don_excel='Chưa đủ dữ liệu' if any(v in ('',None) for v in adjustments) else 'Đã ghi',
                         khach_tra_excel=entry['khach_phai_tra'],tong_web=web['total'],
                         ma_sales_orders_lien_ket=' | '.join(sorted(set(web['links']+aliases[key]['alias_links']))),
                         nhom=group,ket_luan='Cần xem',ly_do='Chưa xác minh đủ căn cứ tiền hàng và loại trùng',
                         cong_du_kien='0'))
    indexed(rows, 'ma_excel')
    if len(rows) != 119 or set(indexed(rows, 'ma_web')) != set(evidence):
        raise ValueError('Incomplete November Web scope')
    for r in rows:
        key = r['ma_web']
        web = evidence[key]
        linked = set(web['links'] + aliases[key]['alias_links'])
        if linked:
            if len(linked)==1 and linked.issubset(counted):
                r.update(ket_luan='Đã tính',ly_do='Liên kết chứng từ dẫn đến đơn thuộc tập doanh số hiện tại.')
            else:
                r['ly_do']='Liên kết chưa duy nhất hoặc dẫn đến chứng từ ngoài tập đã tính.'
            continue
        if key not in details:
            continue
        original = lines[r['ma_excel']]
        if any(v not in (None,'') and Decimal(str(v)) != 0
               for line in original for v in (line[45],line[47],line[19])):
            r['ly_do']='Có hoàn hàng hoặc điều chỉnh cấp đơn; cần đối chiếu chứng từ.'
            continue
        goods = [line for line in original if sku(line[9])]
        fees = [line for line in original if not sku(line[9])]
        excel_items = Counter((sku(l[9]), Decimal(str(l[12])), Decimal(str(l[17]))) for l in goods)
        web_items = Counter((sku(l['sku']), Decimal(l['qty']), Decimal(l['net'])) for l in details[key]['items'])
        net = sum(Decimal(str(l[17])) for l in goods)
        ok = (r['id_sapo'] and r['ma_ghn'] and web['source']=='lock' and
              web['store']=='CỬA HÀNG LOCKNLOCK CẦN THƠ' and r['ngay_don_vn']==web['day'] and r['ngay_don_vn'].startswith('2026-11-') and
              web['ordered_at_verified'] and web['status']=='completed' and web['ghn_status']=='delivered' and
              not web['links'] and not aliases[key]['alias_links'] and
              original and
              all(l[18] == 0 for l in goods) and
              all(str(l[10]).strip().upper()=='PHÍ VẬN CHUYỂN' for l in fees) and
              sum(Decimal(str(l[17])) for l in fees)==Decimal(str(web['shipping'])) and
              net==Decimal(r['tien_hang_web']) and Decimal(str(web['items_tax']))==0 and
              net+Decimal(str(web['shipping']))==Decimal(str(web['total']))==Decimal(r['khach_tra_excel']))
        if ok and candidate_lines_disjoint(excel_items,web_items,counted_skus):
            r.update(ket_luan='Ứng viên cần xác minh',tien_tham_khao_ung_vien=str(net),
                     ly_do='Khớp dòng hàng. Chưa chứng thực ID Sapo của dòng Excel, mã thay thế/combo và đối chiếu toàn bộ nguồn lịch sử. Cần chứng từ hoàn và điều chỉnh rõ.')
        elif ok:
            r['ly_do']='Có SKU xuất hiện trong tập đã tính hoặc dòng hàng chưa khớp; SKU trùng riêng lẻ không xác lập trùng đơn.'
    return rows


if __name__ == '__main__':
    result = report(Path(sys.argv[1]))
    writer = csv.DictWriter(sys.stdout, fieldnames=result[0].keys())
    writer.writeheader()
    writer.writerows(result)
