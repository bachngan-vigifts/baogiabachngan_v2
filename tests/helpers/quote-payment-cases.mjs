// Shared regression matrix for domain and real browser click tests.
export const paymentCases=['Số tài khoản','STK','Tài khoản'].flatMap(label=>[',',';','|','\n'].map(separator=>({label,separator,
 notes:owner=>`${label}: 123456${separator} Chủ tài khoản: ${owner}`,
 customer:owner=>`Ghi chú khách hàng: ${owner}; Chủ tài khoản: ${owner}`,
})));
