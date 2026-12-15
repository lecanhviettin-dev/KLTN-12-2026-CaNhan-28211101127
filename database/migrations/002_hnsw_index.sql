-- Đánh chỉ mục Vector HNSW (Hierarchical Navigable Small World) sử dụng khoảng cách Cosine
-- Giúp tìm kiếm hình ảnh tương đồng đạt tốc độ siêu tốc dưới 50ms
CREATE INDEX IF NOT EXISTS idx_product_images_vector 
ON product_images 
USING hnsw (image_vector vector_cosine_ops) 
WITH (m = 16, ef_construction = 64);