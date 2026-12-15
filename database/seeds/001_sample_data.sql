-- 1. NẠP TÀI KHOẢN MẪU CHO 5 VAI TRÒ (Mật khẩu mặc định: 123456)
INSERT INTO users (id, role_id, full_name, email, password_hash, secondary_pin_hash) VALUES
-- Admin / Owner (PIN cấp 2 mặc định: 999999)
('a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', (SELECT id FROM roles WHERE role_code = 'ADMIN'), 'Lê Cảnh Việt Tín (Owner)', 'admin@furniture.com', '$2b$12$eImiTXuWVxfM37uY4JANjO5yYVqJ0x5C8aB7pM1.eH9Xy6v5uC1S2', '$2b$12$eImiTXuWVxfM37uY4JANjO5yYVqJ0x5C8aB7pM1.eH9Xy6v5uC1S2'),
-- NV CSKH
('b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22', (SELECT id FROM roles WHERE role_code = 'CSKH'), 'Nguyễn Văn CSKH', 'cskh@furniture.com', '$2b$12$eImiTXuWVxfM37uY4JANjO5yYVqJ0x5C8aB7pM1.eH9Xy6v5uC1S2', NULL),
-- NV Kho & Logistics
('c0eebc99-9c0b-4ef8-bb6d-6bb9bd380a33', (SELECT id FROM roles WHERE role_code = 'LOGISTICS'), 'Trần Văn Kho', 'kho@furniture.com', '$2b$12$eImiTXuWVxfM37uY4JANjO5yYVqJ0x5C8aB7pM1.eH9Xy6v5uC1S2', NULL),
-- Khách hàng đăng ký
('d0eebc99-9c0b-4ef8-bb6d-6bb9bd380a44', (SELECT id FROM roles WHERE role_code = 'CUSTOMER'), 'Nguyễn Thị Khách', 'khachhang@gmail.com', '$2b$12$eImiTXuWVxfM37uY4JANjO5yYVqJ0x5C8aB7pM1.eH9Xy6v5uC1S2', NULL)
ON CONFLICT (email) DO NOTHING;

-- 2. NẠP DANH MỤC SẢN PHẨM MẪU
INSERT INTO categories (id, name, slug) VALUES
(1, 'Sofa & Ghế', 'sofa-ghe'),
(2, 'Bàn ăn & Bàn làm việc', 'ban-an-ban-lam-viec'),
(3, 'Đèn trang trí', 'den-trang-tri'),
(4, 'Tủ & Kệ', 'tu-ke')
ON CONFLICT (slug) DO NOTHING;

-- 3. NẠP SẢN PHẨM NỘI THẤT THỬ NGHIỆM (Sử dụng chuẩn Hex UUID)
INSERT INTO products (id, category_id, name, slug, style_tag, description, material) VALUES
('11111111-9c0b-4ef8-bb6d-6bb9bd380a01', 1, 'Sofa Băng Scandinavia Gỗ Sồi', 'sofa-bang-scandinavia-go-soi', 'Scandinavian', 'Sofa tối giản phong cách Bắc Âu mang lại không gian ấm cúng.', 'Gỗ sồi & Vải nỉ'),
('22222222-9c0b-4ef8-bb6d-6bb9bd380a02', 2, 'Bàn Ăn Indochine Gỗ Mịn Kèm Ghế', 'ban-an-indochine-go-min', 'Indochine', 'Bàn ăn phong cách Đông Dương sang trọng, hoa văn tinh tế.', 'Gỗ tự nhiên & Mây nát'),
('33333333-9c0b-4ef8-bb6d-6bb9bd380a03', 3, 'Đèn Thả Tối Giản Minimalist', 'den-tha-toi-gian-minimalist', 'Minimalist', 'Đèn thả trần hiện đại tinh xảo cho phòng khách.', 'Kim loại sơn tĩnh điện')
ON CONFLICT (slug) DO NOTHING;

-- 4. NẠP BIẾN THỂ SKU VÀ TỒN KHO
INSERT INTO product_skus (product_id, sku_code, color, dimensions, price, stock_quantity) VALUES
('11111111-9c0b-4ef8-bb6d-6bb9bd380a01', 'SOFA-SCAN-GRAY', 'Xám Ghi', '200 x 85 x 75 cm', 8500000.00, 15),
('22222222-9c0b-4ef8-bb6d-6bb9bd380a02', 'BAN-INDO-BROWN', 'Nâu Trầm', '160 x 80 x 75 cm', 12500000.00, 8),
('33333333-9c0b-4ef8-bb6d-6bb9bd380a03', 'DEN-MINI-BLACK', 'Đen Tuyền', '30 x 30 x 120 cm', 1200000.00, 30)
ON CONFLICT (sku_code) DO NOTHING;