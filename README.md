Thông tin đề tài: Tên đề tài, Sinh viên thực hiện (Lê Cảnh Việt Tín – 28211101127), Giảng viên hướng dẫn (ThS. Đỗ Thành Bảo Ngọc).

Công nghệ sử dụng: ReactJS, Tailwind CSS, Python FastAPI, PostgreSQL, VNPAY Sandbox, GHN Staging.

Hướng dẫn cài đặt & chạy nhanh (Quick Start): Các lệnh pip install -r requirements.txt, uvicorn main:app --reload cho Backend và npm install, npm run dev cho Frontend.

Tài khoản kiểm thử (Demo Accounts): ADMIN: le123@gmail.com - MK:123456 -MK pin: 123456 TK: test ngân hàng:Ngân hàng: NCB

Số thẻ: 9704198526191432198

Tên chủ thẻ: NGUYEN VAN A

Ngày phát hành: 07/15

Mã OTP: 123456
# Furniture AI Store

## Giới thiệu

**Furniture AI Store** là nền tảng thương mại điện tử chuyên biệt cho lĩnh vực nội thất, kết hợp trải nghiệm mua sắm trực tuyến thông minh với hệ thống quản trị vận hành khép kín. Hệ thống được thiết kế theo mô hình phân quyền chặt chẽ, đáp ứng trọn vẹn nghiệp vụ cho cả khách hàng lẫn đội ngũ vận hành nội bộ:

* **Phân hệ Cửa hàng (Dành cho Khách hàng):** Hỗ trợ tra cứu sản phẩm đa chiều (theo từ khóa, danh mục, phong cách thiết kế, khoảng giá) và tích hợp **AI gợi ý thông minh** dựa trên thị hiếu và hình ảnh. Khách hàng có thể quản lý giỏ hàng, đặt mua, thanh toán trực tuyến qua cổng **VNPAY** và theo dõi hành trình giao nhận tự động qua **Giao Hàng Nhanh (GHN)**.
* **Phân hệ Vận hành nội bộ (Dành cho Nhân viên & Quản trị viên):** Cung cấp không gian làm việc chuyên biệt theo từng vai trò nghiệp vụ, bao gồm **Chăm sóc khách hàng** (tư vấn trực tuyến, xử lý đánh giá), **Quản lý kho vận** (nhập xuất tồn, điều phối đơn hàng) và **Quản trị hệ thống** (thống kê doanh thu, kê khai thuế và kiểm soát toàn diện).

## Chức năng

- **Tài khoản và phân quyền:** Đăng ký, đăng nhập bằng JWT; phân hệ theo các vai trò `CUSTOMER`, `CSKH`, `LOGISTICS` và `ADMIN`. `GUEST` được định nghĩa trong dữ liệu vai trò cho khách chưa đăng nhập.
- **Danh mục sản phẩm:** Duyệt và tìm sản phẩm; lọc theo từ khóa, danh mục, phong cách và khoảng giá; xem chi tiết và sản phẩm liên quan.
- **Tìm kiếm bằng ảnh:** Tải ảnh phòng hoặc sản phẩm để phân tích phong cách và tìm sản phẩm tương đồng. Xử lý ảnh sử dụng vector, tìm kiếm tương đồng và các thành phần AI cấu hình trong backend.
- **Tư vấn và gợi ý AI:** Trợ lý Kiến Trúc Sư AI tư vấn nội thất; có API gợi ý sản phẩm và bản tin gợi ý định kỳ.
- **Giỏ hàng và đơn hàng:** Quản lý giỏ hàng, kiểm tra tồn kho, đặt hàng COD hoặc tạo đường dẫn thanh toán VNPAY Sandbox; xem, hủy và xác nhận đã nhận đơn theo trạng thái cho phép.
- **Thanh toán:** Tạo URL thanh toán VNPAY, xác thực chữ ký callback và chỉ cập nhật đơn khi phản hồi hợp lệ. Có hỗ trợ đặt đơn COD.
- **Giao nhận GHN:** Tra cứu tỉnh/phường, tính phí giao hàng, tạo vận đơn GHN Sandbox, đồng bộ trạng thái và theo dõi đơn.
- **Kho hàng:** Quản lý tồn kho, lịch sử nhập hàng và dữ liệu sản phẩm.
- **CSKH:** Dashboard hỗ trợ khách hàng, tin nhắn/live chat, ticket và phản hồi đánh giá sản phẩm.
- **Quản trị:** Quản lý sản phẩm nháp, đăng bán và cập nhật/xóa sản phẩm; các chức năng phân tích thẩm mỹ và theo dõi hoạt động liên quan.
- **Thuế:** Xác thực PIN cấp 2, tổng hợp nghĩa vụ thuế theo kỳ và xuất chứng từ khi có nghiệp vụ phù hợp.
- **Đánh giá:** Khách hàng gửi đánh giá sản phẩm; CSKH có thể phản hồi.

### Vai trò

Các vai trò được khởi tạo trong [001_init_schema.sql](./database/migrations/001_init_schema.sql) gồm `GUEST`, `CUSTOMER`, `CSKH`, `LOGISTICS`, `ADMIN`. Đăng ký thông thường tạo tài khoản khách hàng; vai trò nhân viên/quản trị được quản lý riêng. Backend bảo vệ các API nội bộ theo vai trò.

## Công nghệ

- **Frontend:** React 18, JavaScript, Vite, React Router, Axios, Lucide React.
- **Backend:** Python, FastAPI, SQLAlchemy async, Uvicorn, Pydantic.
- **Cơ sở dữ liệu:** PostgreSQL, `asyncpg`, extension `pgvector` và `uuid-ossp`.
- **AI:** Google Gemini API cho trợ lý; các module trích xuất đặc trưng/tìm kiếm ảnh và vector được tích hợp trong backend.
- **Thanh toán và vận chuyển:** VNPAY Sandbox, GHN Sandbox.
- **Email:** SMTP; cấu hình tùy chọn để gửi thông báo và bản tin.

## Cấu trúc repository

```text
.
├── ai_services/
│   ├── chatbot_rag/             # Thành phần chatbot/RAG
│   ├── recommendation/          # Thành phần gợi ý
│   └── style_recognition/       # Trích xuất đặc trưng và tìm kiếm phong cách
├── backend/
│   ├── app/
│   │   ├── api/v1/endpoints/    # FastAPI routers
│   │   ├── core/                # Cấu hình, cơ sở dữ liệu, xác thực
│   │   ├── models/              # Models
│   │   ├── schemas/             # Pydantic schemas
│   │   ├── services/            # Nghiệp vụ, GHN, email, AI
│   │   └── utils/               # Tiện ích dùng chung
│   ├── static/                  # Ảnh sản phẩm, ảnh tải lên/đánh giá
│   ├── main.py                  # Khởi tạo FastAPI
│   └── requirements.txt
├── database/
│   ├── migrations/              # SQL schema và chỉ mục vector
│   ├── seeds/                   # Dữ liệu mẫu
│   └── furniture_ai_store.sql   # PostgreSQL dump
├── frontend/
│   ├── src/
│   │   ├── api/                 # Cấu hình Axios
│   │   ├── components/          # Thành phần giao diện
│   │   ├── context/             # React context
│   │   ├── pages/               # Các trang
│   │   ├── router/              # Điều hướng
│   │   └── utils/               # Tiện ích giao diện
│   └── package.json
└── README.md
```

## Yêu cầu

- Python 3.10 trở lên và `pip`.
- Node.js và npm.
- PostgreSQL có cài extension `pgvector` và `uuid-ossp`.
- Trình duyệt web.
- Các dịch vụ ngoài nếu cần sử dụng: thông tin VNPAY Sandbox, GHN Sandbox, Google Gemini API và SMTP.

## Cài đặt và chạy local

### 1. Lấy mã nguồn

```bash
git clone https://github.com/lecanhviettin-dev/KLTN-12-2026-CaNhan-28211101127.git
cd KLTN-12-2026-CaNhan-28211101127
```

### 2. Cấu hình cơ sở dữ liệu

Backend kết nối PostgreSQL qua `DATABASE_URL`. Cơ sở dữ liệu cần có schema tương thích với các truy vấn của ứng dụng và hỗ trợ `pgvector`.

Repository có các tệp SQL trong `database/migrations/` và một PostgreSQL dump tại `database/furniture_ai_store.sql`. Dump được tạo từ PostgreSQL 18.6; chỉ phục hồi vào cơ sở dữ liệu local/dev đã chuẩn bị phù hợp. Không phục hồi dump hoặc chạy các script sửa dữ liệu trên cơ sở dữ liệu đang vận hành nếu chưa sao lưu và kiểm tra nội dung.

Schema migration là nền tảng ban đầu; backend có thêm các script nâng cấp schema trong `backend/`. Các script này không được tự chạy khi khởi động API. Kiểm tra schema hiện tại và chọn script phù hợp trước khi chạy.

### 3. Cấu hình và chạy backend

Tạo `backend/.env` từ mẫu sau, thay các giá trị placeholder bằng thông tin của môi trường riêng. Không commit file `.env` hoặc bí mật dịch vụ:

```dotenv
DATABASE_URL=postgresql+asyncpg://<user>:<password>@localhost:5432/furniture_ai_db
SECRET_KEY=<chuoi-bi-mat-ngau-nhien>
ACCESS_TOKEN_EXPIRE_MINUTES=11520
API_V1_STR=/api/v1
PROJECT_NAME=Furniture AI Store
FRONTEND_URL=http://localhost:5173

# Google Gemini (tùy chọn)
GEMINI_API_KEY=<gemini-api-key>
GEMINI_MODEL_NAME=gemini-2.5-flash

# VNPAY Sandbox
VNPAY_TMN_CODE=<vnpay-tmn-code>
VNPAY_HASH_SECRET=<vnpay-hash-secret>
VNPAY_PAYMENT_URL=https://sandbox.vnpayment.vn/paymentv2/vpcpay.html
VNPAY_RETURN_URL=http://127.0.0.1:8005/api/v1/payments/vnpay-return

# GHN Sandbox
GHN_API_URL=https://dev-online-gateway.ghn.vn/shiip/public-api
GHN_TOKEN=<ghn-token>
GHN_SHOP_ID=<ghn-shop-id>
GHN_FROM_DISTRICT_ID=<district-id-kho-gui>
GHN_FROM_WARD_CODE=<ward-code-kho-gui>

# SMTP (tùy chọn)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=<email-gui>
SMTP_PASSWORD=<smtp-app-password>
SMTP_FROM_NAME=Furniture AI Store
```

Cài các package được khai báo và khởi động API:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn main:app --reload --host 127.0.0.1 --port 8005
```

Hoặc dùng lệnh tương ứng để kích hoạt môi trường trên macOS/Linux:

```bash
source .venv/bin/activate
```

API mặc định chạy tại `http://localhost:8005`. Trang tài liệu FastAPI là `http://localhost:8005/docs`; OpenAPI JSON ở `http://localhost:8005/api/v1/openapi.json`.

**Lưu ý dependency backend/AI:** `backend/requirements.txt` chưa khai báo đầy đủ package đang được import trong mã nguồn. `python-dotenv`, `numpy`, `torch` và `torchvision` được dùng trực tiếp; `open_clip_torch` và `google-generativeai` được dùng cho các nhánh AI tương ứng. Cài PyTorch/torchvision theo hướng dẫn chính thức phù hợp với hệ điều hành và CPU/GPU, sau đó cài thêm các package còn thiếu. Chỉ chạy `pip install -r requirements.txt` trên môi trường sạch hiện chưa đảm bảo backend khởi động hoặc mọi chức năng AI hoạt động.

### 4. Cài đặt và chạy frontend

Frontend hiện cấu hình API tại `http://localhost:8005/api/v1` trong `frontend/src/api/axiosClient.js` và một số trang dùng trực tiếp cùng địa chỉ. Khi đổi host/port backend, cập nhật các URL tương ứng trong mã frontend.

Giữ backend đang chạy và mở terminal thứ hai tại thư mục gốc repository:

```powershell
cd frontend
npm install
npm run dev
```

Vite mặc định mở frontend tại `http://localhost:5173`.

## Lệnh thường dùng

Chạy tại thư mục tương ứng:

| Thư mục | Lệnh | Mục đích |
|---|---|---|
| `backend/` | `cd C:\KLTN\furniture-ai-ecommerce\backend` | Di chuyển vào backend |
| `backend/` | `python main.py` | Chạy backend |
| `frontend/` | `cd C:\KLTN\furniture-ai-ecommerce\frontend` | Di chuyển vào frontend |
| `frontend/` | `npm run dev` | chạy frontend |

`frontend/package.json` không khai báo script kiểm thử tự động; backend cũng chưa khai báo bộ lệnh test chung trong `requirements.txt`.

## API

API router có tiền tố `/api/v1`. Các nhóm endpoint chính:

| Đường dẫn | Chức năng |
|---|---|
| `/auth` | Đăng ký và đăng nhập |
| `/products` | Danh mục sản phẩm, tìm kiếm ảnh, chi tiết, đánh giá |
| `/cart` | Giỏ hàng |
| `/orders` | Đơn hàng khách hàng |
| `/payments` | COD, tạo URL VNPAY và callback |
| `/logistics` | Tính cước, địa giới GHN, kho và vận đơn |
| `/admin` | Quản lý sản phẩm và nghiệp vụ quản trị |
| `/cskh` | Ticket, tin nhắn, đánh giá và phản hồi CSKH |
| `/tax` | Tổng hợp thuế, PIN cấp 2 và chứng từ |
| `/ai-assistant` | Trợ lý tư vấn thiết kế |
| `/recommendations` | Gợi ý, theo dõi tương tác và bản tin |

Danh sách endpoint đầy đủ có trong OpenAPI tại `/docs`.

## Lưu ý vận hành

- Dùng thông tin VNPAY và GHN Sandbox khi phát triển; việc tạo URL thanh toán hoặc vận đơn sandbox không thay thế giao dịch dịch vụ production.
- Nếu không cấu hình SMTP, ứng dụng có thể bỏ qua gửi email và ghi cảnh báo; nếu không có Gemini API key, trợ lý AI trực tuyến có thể không khả dụng hoặc dùng nhánh dự phòng.
- Đảm bảo địa chỉ callback VNPAY có thể truy cập từ môi trường VNPAY khi kiểm thử tích hợp. `localhost`/`127.0.0.1` chỉ phù hợp với luồng local mô phỏng; callback sandbox từ bên ngoài cần URL public phù hợp và cấu hình allowlist tương ứng.
- Upload ảnh và tìm kiếm vector cần các thư viện AI cùng dữ liệu vector phù hợp trong PostgreSQL.
- Backend hiện cấu hình CORS cho mọi origin trong mã nguồn. Trước khi triển khai public, cần giới hạn origin theo môi trường.
- Không sử dụng mật khẩu mẫu, secret mặc định hoặc dữ liệu trong dump local cho môi trường production.

## Trạng thái dự án

README này mô tả cấu trúc và các tính năng có trong mã nguồn hiện tại. Một số tích hợp phụ thuộc cấu hình dịch vụ bên ngoài và schema/dữ liệu cơ sở dữ liệu sẵn có; kết quả có thể khác theo môi trường triển khai.
