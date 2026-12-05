-- Tên kho bên Sapo khi kho CRM đổi tên hoặc nhiều kho CRM dùng chung một kho Sapo (vd. tách CH LOCK / CH MINH LONG).
-- Rỗng = trùng tên kho CRM. Chỉ thêm cột, không đổi dữ liệu.
ALTER TABLE warehouses ADD COLUMN sapo_location text NOT NULL DEFAULT '';
