import csv
import json
import tempfile
import unittest
from pathlib import Path
from openpyxl import Workbook
from lock_nov_web_dry_run import report


class ReportTest(unittest.TestCase):
    def run_fixture(self, *, order_at='2026-10-31T17:00:00Z', refund=None, adjustment=0, link=None, sapo='S1', combo=False):
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            def write(name,data):
                (folder/name).write_text(json.dumps(data))
            counted=[dict(order_no=f'POS{i}',items=[['COMBO' if combo else 'B',1]],n=1,missing_sku=0) for i in range(373)]
            write('counted373-sku.json',counted)
            wb=Workbook()
            entries=[]; sources=[]; evidence=[]; aliases=[]
            for i in range(119):
                k=str(i); code=f'WEB#{k}-GHN-G{k}'
                l=[None]*49
                for j,v in {1:code,9:'A',12:1,17:100,18:0,19:adjustment,45:refund,47:refund,48:None}.items():l[j]=v
                wb.active.append(l)
                entries.append(dict(phan_loai='khớp danh tính Web, cần loại trùng POS/CRM',ma_excel=code,ma_sapo=code,ma_ghn='G'+k,ma_web=k,tien_hang_web_tham_chieu=100 if i==0 else 110,tien_dong_khong_ma_hang=0,khach_phai_tra=100))
                sources.append(dict(external_id=k,ghn_order_code='G'+k,id=k,sapo_order_id=sapo,sapo_order_code='REF'+k,ordered_at=order_at))
                evidence.append(dict(external_id=k,links=[],source='lock',store='CỬA HÀNG LOCKNLOCK CẦN THƠ',ordered_at_verified=True,day='2026-11-01',status='completed',ghn_status='delivered',shipping=0,discount=0,items_tax=0,total=100))
                aliases.append(dict(ext=k,alias_links=[link] if i==0 and link else []))
            wb.save(folder/'ledger.xlsx')
            write('web119-evidence.json',evidence);write('web119-alias.json',aliases)
            write('web12-lines.json',[dict(external_id='0',items=[dict(sku='A',qty='1',net='100')])])
            (folder/'web.ndjson').write_text('\n'.join(map(json.dumps,sources)))
            with (folder/'doi-chieu-537.csv').open('w') as f:
                cw=csv.DictWriter(f,fieldnames=entries[0]);cw.writeheader();cw.writerows(entries)
            first=report(folder)
            self.assertEqual(first,report(folder))
            self.assertEqual(sum(int(r['cong_du_kien']) for r in first),0)
            return first[0]

    def test_unique_counted_order_link(self):
        self.assertEqual(self.run_fixture(link='POS0')['ket_luan'],'Đã tính')

    def test_combo_and_unverified_sapo_id(self):
        r=self.run_fixture(combo=True,refund=0)
        self.assertEqual(r['ket_luan'],'Ứng viên cần xác minh')
        self.assertEqual(r['tien_tham_khao_ung_vien'],'100')

    def test_blank_return_does_not_mean_zero(self):
        r=self.run_fixture()
        self.assertEqual((r['sl_tra_excel'],r['tien_hoan_excel']),('',''))

    def test_delivery_status_does_not_establish_date(self):
        r=self.run_fixture()
        self.assertEqual((r['ngay_don_vn'],r['ngay_giao_xac_minh']),('2026-11-01',''))

    def test_outside_period_in_vietnam(self):
        self.assertEqual(self.run_fixture(order_at='2026-11-30T17:00:00Z')['tien_tham_khao_ung_vien'],'')

    def test_positive_return_is_not_a_candidate(self):
        self.assertEqual(self.run_fixture(refund=1)['tien_tham_khao_ung_vien'],'')

    def test_blank_adjustment_is_unknown(self):
        self.assertEqual(self.run_fixture(adjustment=None)['chiet_khau_cap_don_excel'],'Chưa đủ dữ liệu')
