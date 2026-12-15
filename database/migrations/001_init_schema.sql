-- Kích hoạt các tiện ích mở rộng cần thiết
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "vector";

-- ==========================================
-- 1. CỤM CSDL QUẢN LÝ NGƯỜI DÙNG & RBAC 5 VAI TRÒ
-- ==========================================

CREATE TABLE IF NOT EXISTS roles (
    id SERIAL PRIMARY KEY,
    role_code VARCHAR(20) UNIQUE NOT NULL, -- GUEST, CUSTOMER, CSKH, LOGISTICS, ADMIN
    role_name VARCHAR(50) NOT NULL
);

-- Thêm 5 vai trò mặc định
INSERT INTO roles (role_code, role_name) VALUES
('GUEST', 'Khách vãng lai'),
('CUSTOMER', 'Khách hàng đã đăng ký'),
('CSKH', 'Nhân viên CSKH'),
('LOGISTICS', 'Nhân viên Kho & Logistics'),
('ADMIN', 'Quản trị viên / Chủ doanh nghiệp')
ON CONFLICT (role_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    role_id INT REFERENCES roles(id) ON DELETE RESTRICT,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    phone_number VARCHAR(15),
    secondary_pin_hash VARCHAR(255), -- Mã PIN Cấp 2 dành riêng cho Admin/Owner
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_addresses (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    recipient_name VARCHAR(100) NOT NULL,
    phone VARCHAR(15) NOT NULL,
    address_line VARCHAR(255) NOT NULL,
    ward VARCHAR(50) NOT NULL,
    district VARCHAR(50) NOT NULL,
    province VARCHAR(50) NOT NULL,
    is_default BOOLEAN DEFAULT FALSE
);

-- ==========================================
-- 2. CỤM SẢN PHẨM, BIẾN THỂ SKU & VECTOR AI
-- ==========================================

CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    slug VARCHAR(100) UNIQUE NOT NULL,
    parent_id INT REFERENCES categories(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    category_id INT REFERENCES categories(id) ON DELETE CASCADE,
    name VARCHAR(200) NOT NULL,
    slug VARCHAR(200) UNIQUE NOT NULL,
    style_tag VARCHAR(50) NOT NULL, -- Scandinavian, Minimalist, Indochine, Modern, Industrial...
    description TEXT,
    material VARCHAR(100),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS product_skus (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID REFERENCES products(id) ON DELETE CASCADE,
    sku_code VARCHAR(50) UNIQUE NOT NULL,
    color VARCHAR(50) NOT NULL,
    dimensions VARCHAR(100), -- Dài x Rộng x Cao
    price DECIMAL(12,2) NOT NULL,
    stock_quantity INT DEFAULT 0 NOT NULL,
    low_stock_threshold INT DEFAULT 5
);

CREATE TABLE IF NOT EXISTS product_images (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID REFERENCES products(id) ON DELETE CASCADE,
    image_url VARCHAR(500) NOT NULL,
    is_primary BOOLEAN DEFAULT FALSE,
    image_vector vector(512) -- Vector đặc trưng do ResNet50 trích xuất
);

-- ==========================================
-- 3. CỤM ĐƠN HÀNG, THANH TOÁN & HÓA ĐƠN
-- ==========================================

CREATE TABLE IF NOT EXISTS orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_code VARCHAR(20) UNIQUE NOT NULL,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    shipping_address TEXT NOT NULL,
    subtotal DECIMAL(12,2) NOT NULL,
    shipping_fee DECIMAL(12,2) DEFAULT 0,
    total_amount DECIMAL(12,2) NOT NULL,
    status VARCHAR(30) DEFAULT 'PENDING', -- PENDING, PACKING, SHIPPING, COMPLETED, CANCELLED
    payment_status VARCHAR(20) DEFAULT 'UNPAID', -- UNPAID, PAID, REFUNDED
    carrier_name VARCHAR(100) DEFAULT 'Giao Hàng Nhanh (GHN)',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS order_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID REFERENCES orders(id) ON DELETE CASCADE,
    sku_id UUID REFERENCES product_skus(id) ON DELETE RESTRICT,
    unit_price DECIMAL(12,2) NOT NULL,
    quantity INT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID REFERENCES orders(id) ON DELETE CASCADE,
    payment_method VARCHAR(20) NOT NULL, -- VNPAY_SANDBOX, COD
    vnp_txn_ref VARCHAR(100),
    amount DECIMAL(12,2) NOT NULL,
    response_code VARCHAR(10),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS invoices (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id UUID REFERENCES orders(id) ON DELETE CASCADE,
    invoice_number VARCHAR(50) UNIQUE NOT NULL,
    pdf_url VARCHAR(500) NOT NULL,
    sent_to_email VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 4. CỤM TƯƠNG TÁC CUSTOMER & CSKH LIVECHAT
-- ==========================================

CREATE TABLE IF NOT EXISTS reviews (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID REFERENCES products(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    rating INT CHECK (rating >= 1 AND rating <= 5),
    comment TEXT,
    status VARCHAR(20) DEFAULT 'PENDING', -- PENDING, APPROVED, HIDDEN
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS chat_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    assigned_cskh_id UUID REFERENCES users(id) ON DELETE SET NULL,
    session_type VARCHAR(20) DEFAULT 'AI_BOT', -- AI_BOT, HUMAN_LIVECHAT
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS chat_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id UUID REFERENCES chat_sessions(id) ON DELETE CASCADE,
    sender_type VARCHAR(20) NOT NULL, -- USER, AI_BOT, CSKH_AGENT
    message_text TEXT NOT NULL,
    metadata JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
-- 5. PHÂN HỆ TÀI CHÍNH & GIẢ LẬP NỘP THUẾ KHO BẠC
-- ==========================================

CREATE TABLE IF NOT EXISTS tax_records (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tax_code VARCHAR(20) NOT NULL,
    tax_period VARCHAR(20) NOT NULL, -- Ví dụ: Q4/2026
    tax_amount DECIMAL(12,2) NOT NULL,
    treasury_account VARCHAR(50) NOT NULL,
    status VARCHAR(20) DEFAULT 'SIMULATED_PAID',
    pdf_receipt_url VARCHAR(500) NOT NULL,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);