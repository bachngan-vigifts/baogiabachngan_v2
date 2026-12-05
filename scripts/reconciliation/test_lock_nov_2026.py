import unittest
from decimal import Decimal
from lock_nov_2026 import extract


def row(cells):
    r = [None] * 49
    for i, v in cells.items():
        r[i] = v
    return r


HEADER = row({1:'Mã ĐH', 2:'Ngày chứng từ', 3:'Chi nhánh', 5:'Trạng thái đơn hàng',
              9:'Mã hàng', 10:'Tên hàng', 17:'Tổng tiền hàng', 19:'CK đơn hàng(%)',
              20:'Khách phải trả', 45:'Số lượng'})
LINE = {1:'TEST_A', 2:'30/11/2026 23:59:59', 3:'MINH LONG - LOCKNLOCK CẦN THƠ',
        5:'Hoàn thành', 9:'SKU1', 12:1, 17:123.45, 18:8, 19:10, 20:200}


class WorkbookTest(unittest.TestCase):
    def read(self, *lines):
        return list(extract(iter([HEADER, *(row(LINE | v) for v in lines)])))

    def test_multiple_lines_keep_fees_out_of_verified_basis(self):
        result, = self.read({}, {9:None, 10:'PHÍ KHÁC', 17:30, 20:None})
        self.assertEqual(result['tong_cot_tien_hang'], Decimal('153.45'))
        self.assertEqual(result['tien_dong_khong_ma_hang'], 30)
        self.assertEqual(result['khach_phai_tra'], 200)
        self.assertEqual(result['doanh_thu_dung_da_xac_minh'], '')
        self.assertIn('chiết khấu', result['ly_do'])

    def test_order_scope(self):
        self.assertEqual(len(self.read({}, {2:'01/12/2026 00:00:00'}, {3:'Minh Long'},
                                       {5:'Đã hủy'}, {5:'Nháp'})), 1)

    def test_full_refund_requires_all_quantities(self):
        self.assertEqual(self.read({20:None, 45:1})[0]['khach_phai_tra'], 0)
        with self.assertRaises(ValueError):
            self.read({20:None, 45:0})

    def test_ambiguous_total_rejected(self):
        with self.assertRaises(ValueError):
            self.read({}, {})


if __name__ == '__main__':
    unittest.main()
