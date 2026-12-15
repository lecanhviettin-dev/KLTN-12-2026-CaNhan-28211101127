import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import {
  Send,
  RefreshCw,
  Star,
  ExternalLink,
  ImagePlus,
  X,
  ZoomIn,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Search
} from 'lucide-react';

const QUICK_REPLIES = [
  'Cảm ơn quý khách đã tin tưởng và đánh giá 5 sao cho Furniture AI Store! Chúc quý khách trải nghiệm tuyệt vời.',
  'Chào bạn, bộ phận CSKH rất tiếc về trải nghiệm chưa trọn vẹn. Bạn vui lòng nhắn qua Live Chat kèm mã đơn để shop hỗ trợ bảo hành/đổi trả ngay nhé!',
  'Dạ sản phẩm hiện vẫn đang sẵn hàng và được bảo hành 12 tháng toàn quốc ạ. Cảm ơn bạn đã ủng hộ!'
];

const ORDER_STATUS_META = {
  PENDING: { label: 'Chờ xác nhận', bg: '#F7F1E3', color: '#8A6327', border: '#E5D5B5' },
  CONFIRMED: { label: 'Đã xác nhận', bg: '#EEF2F6', color: '#3B5978', border: '#CFD9E3' },
  PROCESSING: { label: 'Đang chuẩn bị hàng', bg: '#EEF2F6', color: '#3B5978', border: '#CFD9E3' },
  SHIPPING: { label: 'Đang giao hàng', bg: '#EEF3F5', color: '#2F6278', border: '#C9DCE3' },
  DELIVERING: { label: 'Đang giao hàng', bg: '#EEF3F5', color: '#2F6278', border: '#C9DCE3' },
  DELIVERED: { label: 'Đã giao thành công', bg: '#EEF2EC', color: '#4A6344', border: '#D5E0D2' },
  COMPLETED: { label: 'Hoàn thành', bg: '#EEF2EC', color: '#4A6344', border: '#D5E0D2' },
  CANCELLED: { label: 'Đã hủy', bg: '#FAF3F2', color: '#9E3B33', border: '#EBD3D0' },
  RETURNED: { label: 'Hoàn trả / Đổi trả', bg: '#F9F1EC', color: '#9A4E28', border: '#E8D2C5' }
};

const getServerOrigin = () => {
  const base = axiosClient.defaults?.baseURL || 'http://localhost:8005';
  return base.replace(/\/api(\/v\d+)?\/?$/i, '').replace(/\/$/, '');
};

const formatCurrency = (val) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(Number(val || 0));

export default function CSKHDashboard() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('chat'); // 'chat' | 'reviews'

  // Toast thông báo thay thế window.alert
  const [toast, setToast] = useState(null); // { message, type: 'success' | 'error' }

  // State Live Chat
  const [tickets, setTickets] = useState([]);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [messages, setMessages] = useState([]);
  const [replyText, setReplyText] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  // State Panel Đơn hàng & Mã vận đơn của khách (Xổ ra / Thu vào chủ động)
  const [isOrdersOpen, setIsOrdersOpen] = useState(false);
  const [customerOrders, setCustomerOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [orderSearchKw, setOrderSearchKw] = useState('');
  const [copiedCode, setCopiedCode] = useState('');

  const chatEndRef = useRef(null);
  const fileInputRef = useRef(null);

  // State Đánh giá Sản phẩm
  const [reviews, setReviews] = useState([]);
  const [unrepliedCount, setUnrepliedCount] = useState(0);
  const [reviewFilter, setReviewFilter] = useState('ALL'); // 'ALL' | 'UNREPLIED' | 'LOW_RATING'
  const [reviewReplyInputs, setReviewReplyInputs] = useState({});
  const [submittingReviewId, setSubmittingReviewId] = useState(null);
  const [loadingReviews, setLoadingReviews] = useState(false);

  const staffInfo = JSON.parse(localStorage.getItem('user_info') || '{}');
  const staffName = staffInfo.full_name || 'Chuyên viên CSKH';

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3500);
  };

  const getImageUrl = (url, fallbackPlaceholder = false) => {
    if (!url) return fallbackPlaceholder ? 'https://via.placeholder.com/80?text=No+Image' : '';
    if (url.startsWith('http') || url.startsWith('blob:') || url.startsWith('data:')) return url;
    return `${getServerOrigin()}${url.startsWith('/') ? '' : '/'}${url}`;
  };

  // --- LOGIC LIVE CHAT ---
  const fetchTickets = async () => {
    try {
      const res = await axiosClient.get('/cskh/tickets');
      if (res.data?.success) {
        setTickets(res.data.data);
        if (res.data.data.length > 0 && !selectedTicket) {
          setSelectedTicket(res.data.data[0]);
        }
      }
    } catch (err) {
      console.error('Lỗi tải danh sách hội thoại CSKH:', err);
    }
  };

  const fetchTicketMessages = async (ticketId) => {
    if (!ticketId) return;
    try {
      const res = await axiosClient.get(`/cskh/tickets/${encodeURIComponent(ticketId)}/messages`);
      if (res.data?.success) {
        setMessages(res.data.data);
      }
    } catch (err) {
      console.error('Lỗi tải tin nhắn:', err);
    }
  };

  // --- LOGIC TẢI ĐƠN HÀNG & MÃ VẬN ĐƠN CỦA KHÁCH ĐANG NHẮN ---
  const fetchCustomerOrders = async (ticket, customKeyword = '') => {
    if (!ticket?.id) return;
    setLoadingOrders(true);
    try {
      const params = new URLSearchParams();
      if (ticket.customer_name) params.set('customer_name', ticket.customer_name);
      if (customKeyword.trim()) params.set('keyword', customKeyword.trim());

      const res = await axiosClient.get(
        `/cskh/tickets/${encodeURIComponent(ticket.id)}/orders?${params.toString()}`
      );
      if (res.data?.success) {
        setCustomerOrders(res.data.data || []);
      }
    } catch (err) {
      console.error('Lỗi tải đơn hàng của khách:', err);
      setCustomerOrders([]);
    } finally {
      setLoadingOrders(false);
    }
  };

  // --- LOGIC ĐÁNH GIÁ SẢN PHẨM ---
  const fetchReviews = async (filter = reviewFilter) => {
    setLoadingReviews(true);
    try {
      const res = await axiosClient.get(`/cskh/reviews?filter_type=${filter}`);
      if (res.data?.success) {
        setReviews(res.data.data);
        setUnrepliedCount(res.data.unreplied_count || 0);
      }
    } catch (err) {
      console.error('Lỗi tải đánh giá CSKH:', err);
    } finally {
      setLoadingReviews(false);
    }
  };

  useEffect(() => {
    fetchTickets();
    fetchReviews(reviewFilter);
  }, []);

  useEffect(() => {
    if (selectedTicket?.id) {
      fetchTicketMessages(selectedTicket.id);
      fetchCustomerOrders(selectedTicket, '');
    }
  }, [selectedTicket]);

  // Tự động cập nhật tin nhắn & danh sách hội thoại mỗi 4 giây khi mở tab Live Chat
  useEffect(() => {
    if (activeTab !== 'chat') return;
    const timer = setInterval(() => {
      fetchTickets();
      if (selectedTicket?.id) {
        fetchTicketMessages(selectedTicket.id);
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [activeTab, selectedTicket]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    fetchReviews(reviewFilter);
  }, [reviewFilter]);

  const handleCopyTracking = (code) => {
    if (!code) return;
    navigator.clipboard?.writeText(code);
    setCopiedCode(code);
    showToast(`Đã sao chép mã vận đơn ${code}`, 'success');
    setTimeout(() => setCopiedCode(''), 2000);
  };

  const handleInsertOrderToReply = (order) => {
    const trackingPart = order.tracking_code
      ? `Mã vận đơn (${order.shipping_carrier}): ${order.tracking_code}`
      : 'Đơn hàng đang được xử lý chưa cấp mã vận đơn';
    const snippet = `Thông tin đơn hàng ${order.order_code} (${trackingPart}) - `;
    setReplyText((prev) => (prev ? `${prev} ${snippet}` : snippet));
  };

  const handleSelectImage = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Vui lòng chỉ chọn tệp hình ảnh (JPG, PNG, WEBP).', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('Dung lượng ảnh tối đa là 5MB.', 'error');
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const clearSelectedImage = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handlePasteImage = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          handleSelectImage(file);
          break;
        }
      }
    }
  };

  const handleSelectTicket = (ticket) => {
    setSelectedTicket(ticket);
    setOrderSearchKw('');
    clearSelectedImage();
    setReplyText('');
  };

  const handleSendChatReply = async (e) => {
    e.preventDefault();
    if ((!replyText.trim() && !selectedFile) || !selectedTicket) return;

    setSendingChat(true);
    try {
      let uploadedImageUrl = null;

      if (selectedFile) {
        const formData = new FormData();
        formData.append('file', selectedFile);

        const uploadRes = await axiosClient.post('/cskh/live-chat/upload-image', formData, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });
        if (!uploadRes.data?.success || !uploadRes.data?.image_url) {
          throw new Error('Không thể tải ảnh lên máy chủ.');
        }
        uploadedImageUrl = uploadRes.data.image_url;
      }

      const res = await axiosClient.post(
        `/cskh/tickets/${encodeURIComponent(selectedTicket.id)}/messages`,
        {
          sender: 'STAFF',
          message: replyText.trim(),
          image_url: uploadedImageUrl
        }
      );
      if (res.data?.success) {
        setReplyText('');
        clearSelectedImage();
        fetchTicketMessages(selectedTicket.id);
        fetchTickets();
      }
    } catch (err) {
      showToast('Lỗi gửi tin nhắn phản hồi: ' + (err.response?.data?.detail || err.message), 'error');
    } finally {
      setSendingChat(false);
    }
  };

  const handleReviewReplySubmit = async (e, reviewId) => {
    e.preventDefault();
    const msg = (reviewReplyInputs[reviewId] || '').trim();
    if (!msg) {
      showToast('Vui lòng nhập nội dung phản hồi đánh giá.', 'error');
      return;
    }

    setSubmittingReviewId(reviewId);
    try {
      const res = await axiosClient.post(`/cskh/reviews/${reviewId}/reply`, {
        sender_name: staffName,
        message: msg
      });
      if (res.data?.success) {
        setReviewReplyInputs((prev) => ({ ...prev, [reviewId]: '' }));
        showToast('Đã đăng phản hồi đánh giá sản phẩm.', 'success');
        fetchReviews(reviewFilter);
      }
    } catch (err) {
      showToast('Lỗi phản hồi đánh giá: ' + (err.response?.data?.detail || err.message), 'error');
    } finally {
      setSubmittingReviewId(null);
    }
  };

  const applyQuickReply = (reviewId, text) => {
    setReviewReplyInputs((prev) => ({ ...prev, [reviewId]: text }));
  };

  return (
    <>
      <style>{`
        .fc-cskh-page {
          position: relative;
          min-height: calc(100vh - 68px);
          background-color: #FAF8F5;
          color: #2C2621;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          overflow-x: hidden;
        }

        /* Watermark Logo chìm phía sau giống ProductList */
        .fc-cskh-watermark {
          position: fixed;
          inset: 0;
          pointer-events: none;
          z-index: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          user-select: none;
          overflow: hidden;
        }

        .fc-cskh-watermark svg {
          width: min(520px, 72vw);
          height: auto;
          color: #8C6D53;
          opacity: 0.042;
        }

        .fc-cskh-watermark-wordmark {
          margin-top: 14px;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: clamp(26px, 3.6vw, 44px);
          font-weight: 600;
          letter-spacing: 0.24em;
          text-transform: uppercase;
          color: #8C6D53;
          opacity: 0.045;
          white-space: nowrap;
        }

        .fc-cskh-container {
          position: relative;
          z-index: 1;
          max-width: 1260px;
          margin: 0 auto;
          padding: 28px 24px 64px;
          animation: fcCskhFadeUp 0.4s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        @keyframes fcCskhFadeUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes fcCskhShimmer {
          0% { background-position: -600px 0; }
          100% { background-position: 600px 0; }
        }

        @keyframes fcCskhToastIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }

        /* Header Banner */
        .fc-cskh-banner {
          background-color: rgba(243, 239, 234, 0.92);
          backdrop-filter: blur(8px);
          border: 1px solid #EAE4DC;
          border-radius: 18px;
          padding: 22px 26px;
          margin-bottom: 24px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 16px;
        }

        .fc-cskh-kicker {
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #8C6D53;
          margin-bottom: 4px;
        }

        .fc-cskh-heading {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 28px;
          font-weight: 600;
          color: #2C2621;
          margin: 0;
          line-height: 1.2;
        }

        .fc-cskh-sub {
          color: #6E655D;
          font-size: 13px;
          margin: 5px 0 0;
        }

        .fc-tab-pill {
          background-color: #FFFFFF;
          color: #6E655D;
          border: 1px solid #DFD7CC;
          padding: 9px 16px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 8px;
          transition: background-color 0.2s ease, color 0.2s ease, border-color 0.2s ease;
        }

        .fc-tab-pill:hover {
          background-color: #EFE9E0;
          color: #2C2621;
        }

        .fc-tab-pill.active {
          background-color: #2C2621;
          color: #FAF8F5;
          border-color: #2C2621;
          font-weight: 600;
        }

        .fc-badge-alert {
          background-color: #9E3B33;
          color: #FAF8F5;
          font-size: 11px;
          font-weight: 600;
          padding: 1px 7px;
          border-radius: 999px;
        }

        .fc-btn-refresh {
          background-color: #FFFFFF;
          color: #2C2621;
          border: 1px solid #DFD7CC;
          padding: 9px 14px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          transition: background-color 0.2s ease, border-color 0.2s ease;
        }

        .fc-btn-refresh:hover {
          background-color: #EFE9E0;
          border-color: #C9BEB0;
        }

        /* Live Chat Layout */
        .fc-chat-shell {
          display: grid;
          grid-template-columns: 320px 1fr;
          background-color: rgba(255, 255, 255, 0.94);
          backdrop-filter: blur(6px);
          border: 1px solid #EAE4DC;
          border-radius: 18px;
          min-height: 600px;
          overflow: hidden;
          box-shadow: 0 10px 30px rgba(44, 38, 33, 0.04);
          animation: fcCskhFadeUp 0.35s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-ticket-sidebar {
          border-right: 1px solid #EAE4DC;
          background-color: #F3EFEA;
          padding: 18px 16px;
          overflow-y: auto;
          max-height: 680px;
        }

        .fc-ticket-card {
          padding: 13px 14px;
          border-radius: 12px;
          margin-bottom: 9px;
          cursor: pointer;
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          transition: transform 0.2s ease, border-color 0.2s ease, background-color 0.2s ease, box-shadow 0.2s ease;
        }

        .fc-ticket-card:hover {
          border-color: #C9BEB0;
          transform: translateY(-1px);
          box-shadow: 0 6px 16px rgba(44, 38, 33, 0.04);
        }

        .fc-ticket-card.active {
          background-color: #EFE9E0;
          border-color: #8C6D53;
          box-shadow: 0 6px 16px rgba(44, 38, 33, 0.05);
        }

        /* Order Drawer */
        .fc-orders-drawer {
          background-color: #F3EFEA;
          border: 1px solid #DFD7CC;
          border-radius: 14px;
          padding: 14px 16px;
          margin-bottom: 14px;
          max-height: 245px;
          overflow-y: auto;
          animation: fcCskhFadeUp 0.25s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-order-item {
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 10px;
          padding: 11px 13px;
          display: flex;
          flex-direction: column;
          gap: 7px;
        }

        .fc-tracking-strip {
          display: flex;
          align-items: center;
          justify-content: space-between;
          background-color: #FAF8F5;
          padding: 6px 10px;
          border-radius: 8px;
          border: 1px dashed #DFD7CC;
          flex-wrap: wrap;
          gap: 6px;
        }

        /* Chat Bubbles */
        .fc-msg-stream {
          flex: 1;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding: 4px 6px 4px 2px;
        }

        .fc-msg-stream::-webkit-scrollbar,
        .fc-ticket-sidebar::-webkit-scrollbar,
        .fc-orders-drawer::-webkit-scrollbar {
          width: 5px;
        }

        .fc-msg-stream::-webkit-scrollbar-thumb,
        .fc-ticket-sidebar::-webkit-scrollbar-thumb,
        .fc-orders-drawer::-webkit-scrollbar-thumb {
          background-color: #DFD7CC;
          border-radius: 999px;
        }

        .fc-msg-bubble {
          padding: 11px 15px;
          max-width: 72%;
          font-size: 13.5px;
          line-height: 1.5;
        }

        .fc-msg-bubble.staff {
          align-self: flex-end;
          background-color: #2C2621;
          color: #FAF8F5;
          border-radius: 14px 14px 4px 14px;
        }

        .fc-msg-bubble.customer {
          align-self: flex-start;
          background-color: #F3EFEA;
          color: #2C2621;
          border: 1px solid #EAE4DC;
          border-radius: 14px 14px 14px 4px;
        }

        .fc-input-clean {
          padding: 10px 13px;
          border-radius: 10px;
          border: 1px solid #DFD7CC;
          background-color: #FAF8F5;
          color: #2C2621;
          font-size: 13.5px;
          outline: none;
          transition: border-color 0.2s ease, background-color 0.2s ease;
        }

        .fc-input-clean:focus {
          border-color: #8C6D53;
          background-color: #FFFFFF;
        }

        .fc-btn-dark {
          background-color: #2C2621;
          color: #FAF8F5;
          border: none;
          padding: 10px 18px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          transition: background-color 0.2s ease, transform 0.15s ease, opacity 0.2s ease;
        }

        .fc-btn-dark:hover:not(:disabled) {
          background-color: #433A33;
        }

        .fc-btn-dark:active:not(:disabled) {
          transform: scale(0.985);
        }

        .fc-btn-dark:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        /* Reviews Panel */
        .fc-reviews-panel {
          background-color: rgba(255, 255, 255, 0.94);
          backdrop-filter: blur(6px);
          border: 1px solid #EAE4DC;
          border-radius: 18px;
          padding: 24px 26px;
          box-shadow: 0 10px 30px rgba(44, 38, 33, 0.04);
          animation: fcCskhFadeUp 0.35s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-review-card {
          background-color: #FFFFFF;
          border-radius: 14px;
          padding: 18px 20px;
          border: 1px solid #EAE4DC;
          transition: border-color 0.2s ease, box-shadow 0.2s ease;
        }

        .fc-review-card.needs-reply {
          border-color: #D8A9A3;
          box-shadow: 0 4px 16px rgba(158, 59, 51, 0.05);
        }

        .fc-skeleton-line {
          height: 15px;
          border-radius: 999px;
          background: linear-gradient(90deg, #F3EFEA 25%, #FAF8F5 50%, #F3EFEA 75%);
          background-size: 1200px 100%;
          animation: fcCskhShimmer 1.4s infinite linear;
        }

        .fc-cskh-toast {
          position: fixed;
          bottom: 24px;
          right: 24px;
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #8C6D53;
          padding: 12px 18px;
          border-radius: 12px;
          font-size: 13.5px;
          box-shadow: 0 14px 32px rgba(44, 38, 33, 0.2);
          z-index: 2600;
          max-width: 380px;
          animation: fcCskhToastIn 0.25s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-cskh-toast.error {
          background-color: #7A2E27;
          border-color: #B85D55;
        }

        @media (max-width: 900px) {
          .fc-chat-shell {
            grid-template-columns: 1fr;
          }
          .fc-ticket-sidebar {
            max-height: 240px;
            border-right: none;
            border-bottom: 1px solid #EAE4DC;
          }
        }
      `}</style>

      {toast && (
        <div className={`fc-cskh-toast ${toast.type === 'error' ? 'error' : ''}`} role="status">
          {toast.message}
        </div>
      )}

      <div className="fc-cskh-page">
        {/* LOGO CHÌM PHÍA SAU NỀN TRANG (GIỐNG PRODUCTLIST) */}
        <div className="fc-cskh-watermark" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="0.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M4 20V11a8 8 0 0 1 16 0v9" />
            <path d="M8 20v-5a4 4 0 0 1 8 0v5" />
            <line x1="3" y1="20" x2="21" y2="20" />
          </svg>
          <div className="fc-cskh-watermark-wordmark">Furniture AI Store</div>
        </div>

        <div className="fc-cskh-container">
          {/* HEADER CSKH PORTAL */}
          <div className="fc-cskh-banner">
            <div>
              <div className="fc-cskh-kicker">Furniture AI Store · Chăm sóc khách hàng</div>
              <h2 className="fc-cskh-heading">Bàn điều hành chăm sóc khách hàng</h2>
              <p className="fc-cskh-sub">
                Hỗ trợ đổi trả qua Live Chat kèm hình ảnh thực tế, tra cứu mã vận đơn &amp; phản hồi đánh giá sản phẩm
              </p>
            </div>

            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className={`fc-tab-pill ${activeTab === 'chat' ? 'active' : ''}`}
              >
                <span>Live Chat Khách Hàng ({tickets.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('reviews')}
                className={`fc-tab-pill ${activeTab === 'reviews' ? 'active' : ''}`}
              >
                <span>Quản Lý Đánh Giá SP</span>
                {unrepliedCount > 0 && <span className="fc-badge-alert">{unrepliedCount}</span>}
              </button>

              <button
                type="button"
                onClick={() => {
                  fetchTickets();
                  fetchReviews(reviewFilter);
                  if (selectedTicket) fetchCustomerOrders(selectedTicket, orderSearchKw);
                }}
                className="fc-btn-refresh"
              >
                <RefreshCw size={14} strokeWidth={1.6} />
                <span>Làm mới</span>
              </button>
            </div>
          </div>

          {/* ===================================================================== */}
          {/* TAB 1: LIVE CHAT KHÁCH HÀNG                                           */}
          {/* ===================================================================== */}
          {activeTab === 'chat' && (
            <div className="fc-chat-shell">
              {/* Cột danh sách hội thoại */}
              <div className="fc-ticket-sidebar">
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    letterSpacing: '0.05em',
                    textTransform: 'uppercase',
                    color: '#5C4D3C',
                    marginBottom: '12px'
                  }}
                >
                  Cuộc trò chuyện ({tickets.length})
                </div>

                {tickets.length === 0 ? (
                  <p style={{ color: '#9A9086', fontSize: '13px', fontStyle: 'italic' }}>
                    Chưa có hội thoại nào.
                  </p>
                ) : (
                  tickets.map((t) => (
                    <div
                      key={t.id}
                      onClick={() => handleSelectTicket(t)}
                      className={`fc-ticket-card ${selectedTicket?.id === t.id ? 'active' : ''}`}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px', gap: '8px' }}>
                        <strong style={{ color: '#2C2621', fontSize: '13.5px' }}>
                          {t.customer_name || 'Khách hàng'}
                        </strong>
                        <span style={{ color: '#9A9086', fontSize: '11px', flexShrink: 0 }}>
                          {t.updated_at}
                        </span>
                      </div>
                      <div style={{ color: '#8C6D53', fontSize: '11.5px', fontWeight: 600, marginBottom: '4px' }}>
                        SĐT: {t.phone_number}
                      </div>
                      <div
                        style={{
                          color: '#6E655D',
                          fontSize: '12.5px',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}
                      >
                        {t.last_message}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Cột nội dung chat + Ngăn kéo Đơn hàng & Mã vận đơn */}
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '20px 22px' }}>
                {selectedTicket ? (
                  <>
                    {/* Thanh tiêu đề hội thoại + Nút xổ ra/thu vào Đơn hàng của khách */}
                    <div
                      style={{
                        borderBottom: '1px solid #EAE4DC',
                        paddingBottom: '13px',
                        marginBottom: '14px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '10px'
                      }}
                    >
                      <div>
                        <strong style={{ color: '#2C2621', fontSize: '15.5px' }}>
                          {selectedTicket.customer_name}
                        </strong>
                        <span
                          style={{
                            color: '#735740',
                            backgroundColor: '#E6DDD0',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            padding: '2px 9px',
                            borderRadius: '999px',
                            marginLeft: '10px'
                          }}
                        >
                          SĐT: {selectedTicket.phone_number}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setIsOrdersOpen((prev) => !prev)}
                        style={{
                          backgroundColor: isOrdersOpen ? '#2C2621' : '#F3EFEA',
                          color: isOrdersOpen ? '#FAF8F5' : '#2C2621',
                          border: '1px solid #DFD7CC',
                          padding: '7px 13px',
                          borderRadius: '9px',
                          fontSize: '12.5px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          transition: 'all 0.2s ease'
                        }}
                      >
                        <span>Đơn hàng &amp; Mã vận đơn ({customerOrders.length})</span>
                        {isOrdersOpen ? <ChevronUp size={15} strokeWidth={1.6} /> : <ChevronDown size={15} strokeWidth={1.6} />}
                      </button>
                    </div>

                    {/* NGĂN KÉO XỔ RA / THU VÀO CHỦ ĐỘNG: DANH SÁCH ĐƠN HÀNG ĐÃ ĐẶT */}
                    {isOrdersOpen && (
                      <div className="fc-orders-drawer">
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '10px',
                            marginBottom: '10px',
                            flexWrap: 'wrap'
                          }}
                        >
                          <div style={{ color: '#5C4D3C', fontSize: '12.5px', fontWeight: 600 }}>
                            Lịch sử đơn hàng đã đặt (đã lọc bỏ giỏ hàng)
                          </div>

                          <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                            <input
                              type="text"
                              value={orderSearchKw}
                              onChange={(e) => setOrderSearchKw(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  fetchCustomerOrders(selectedTicket, orderSearchKw);
                                }
                              }}
                              placeholder="Tìm SĐT khác / mã đơn..."
                              style={{
                                backgroundColor: '#FFFFFF',
                                color: '#2C2621',
                                border: '1px solid #DFD7CC',
                                borderRadius: '8px',
                                padding: '5px 9px',
                                fontSize: '12px',
                                width: '185px',
                                outline: 'none'
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => fetchCustomerOrders(selectedTicket, orderSearchKw)}
                              style={{
                                backgroundColor: '#2C2621',
                                color: '#FAF8F5',
                                border: 'none',
                                borderRadius: '8px',
                                padding: '5px 10px',
                                fontSize: '12px',
                                fontWeight: 500,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                            >
                              <Search size={12} strokeWidth={1.7} />
                              <span>Lọc</span>
                            </button>
                          </div>
                        </div>

                        {loadingOrders ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '6px 0' }}>
                            <div className="fc-skeleton-line" style={{ width: '85%' }} />
                            <div className="fc-skeleton-line" style={{ width: '70%' }} />
                          </div>
                        ) : customerOrders.length === 0 ? (
                          <div style={{ color: '#6E655D', fontSize: '12.5px', textAlign: 'center', padding: '12px 0' }}>
                            Chưa tìm thấy đơn hàng nào gắn với SĐT <strong>{selectedTicket.phone_number}</strong>. Bạn có thể nhập SĐT đặt hàng hoặc mã đơn ở ô bên trên để tra cứu.
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
                            {customerOrders.map((ord) => {
                              const stMeta = ORDER_STATUS_META[ord.status] || {
                                label: ord.status,
                                bg: '#F3EFEA',
                                color: '#5C4D3C',
                                border: '#DFD7CC'
                              };

                              return (
                                <div key={ord.id} className="fc-order-item">
                                  {/* Hàng 1 */}
                                  <div
                                    style={{
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      flexWrap: 'wrap',
                                      gap: '8px'
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                      <strong style={{ color: '#2C2621', fontSize: '13px' }}>{ord.order_code}</strong>
                                      <span
                                        style={{
                                          backgroundColor: stMeta.bg,
                                          color: stMeta.color,
                                          border: `1px solid ${stMeta.border}`,
                                          fontSize: '11px',
                                          fontWeight: 600,
                                          padding: '2px 9px',
                                          borderRadius: '999px'
                                        }}
                                      >
                                        {stMeta.label}
                                      </span>
                                      <span style={{ color: '#9A9086', fontSize: '11.5px' }}>{ord.created_at}</span>
                                    </div>

                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                      <strong style={{ color: '#4A6344', fontSize: '13px' }}>
                                        {formatCurrency(ord.total_amount)}
                                      </strong>
                                      <button
                                        type="button"
                                        onClick={() => handleInsertOrderToReply(ord)}
                                        title="Chèn thông tin đơn này vào ô nhập phản hồi"
                                        style={{
                                          backgroundColor: '#EFE9E0',
                                          color: '#5C4D3C',
                                          border: '1px solid #DFD7CC',
                                          borderRadius: '7px',
                                          padding: '3px 9px',
                                          fontSize: '11.5px',
                                          fontWeight: 600,
                                          cursor: 'pointer'
                                        }}
                                      >
                                        + Chèn vào chat
                                      </button>
                                    </div>
                                  </div>

                                  {/* Hàng 2: Mã vận đơn */}
                                  <div className="fc-tracking-strip">
                                    <div style={{ fontSize: '12px', color: '#6E655D', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                      <span>Vận chuyển ({ord.shipping_carrier}):</span>
                                      {ord.tracking_code ? (
                                        <strong style={{ color: '#735740', letterSpacing: '0.4px' }}>
                                          {ord.tracking_code}
                                        </strong>
                                      ) : (
                                        <span style={{ color: '#9A9086', fontStyle: 'italic' }}>
                                          Chưa tạo mã vận đơn
                                        </span>
                                      )}
                                    </div>

                                    {ord.tracking_code && (
                                      <button
                                        type="button"
                                        onClick={() => handleCopyTracking(ord.tracking_code)}
                                        style={{
                                          backgroundColor: copiedCode === ord.tracking_code ? '#EEF2EC' : '#FFFFFF',
                                          color: copiedCode === ord.tracking_code ? '#4A6344' : '#2C2621',
                                          border: '1px solid #DFD7CC',
                                          borderRadius: '6px',
                                          padding: '2px 8px',
                                          fontSize: '11px',
                                          fontWeight: 500,
                                          cursor: 'pointer',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '4px'
                                        }}
                                      >
                                        {copiedCode === ord.tracking_code ? (
                                          <>
                                            <Check size={12} strokeWidth={1.7} /> Đã copy
                                          </>
                                        ) : (
                                          <>
                                            <Copy size={12} strokeWidth={1.6} /> Copy vận đơn
                                          </>
                                        )}
                                      </button>
                                    )}
                                  </div>

                                  {/* Hàng 3: Tóm tắt sản phẩm */}
                                  {ord.items && ord.items.length > 0 && (
                                    <div style={{ fontSize: '11.5px', color: '#6E655D', lineHeight: '1.45' }}>
                                      {ord.items.map((it, i) => (
                                        <span key={i}>
                                          • {it.product_name} (x{it.quantity})
                                          {i < ord.items.length - 1 ? '   ' : ''}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Danh sách tin nhắn */}
                    <div
                      className="fc-msg-stream"
                      style={{ maxHeight: isOrdersOpen ? '250px' : '420px' }}
                    >
                      {messages.map((m, idx) => {
                        const isStaff = m.sender === 'STAFF';
                        const fullImgUrl = getImageUrl(m.image_url, false);

                        return (
                          <div
                            key={m.id || idx}
                            className={`fc-msg-bubble ${isStaff ? 'staff' : 'customer'}`}
                          >
                            <div
                              style={{
                                fontSize: '11px',
                                marginBottom: '5px',
                                fontWeight: 600,
                                color: isStaff ? '#D8CFC4' : '#8C6D53'
                              }}
                            >
                              {isStaff ? 'Chuyên viên CSKH (Bạn)' : selectedTicket.customer_name} · {m.created_at}
                            </div>

                            {fullImgUrl && (
                              <div
                                onClick={() => setLightboxUrl(fullImgUrl)}
                                title="Bấm để phóng to ảnh"
                                style={{
                                  position: 'relative',
                                  marginBottom: m.message ? '7px' : '0',
                                  borderRadius: '9px',
                                  overflow: 'hidden',
                                  cursor: 'zoom-in',
                                  border: isStaff
                                    ? '1px solid rgba(250, 248, 245, 0.2)'
                                    : '1px solid #DFD7CC'
                                }}
                              >
                                <img
                                  src={fullImgUrl}
                                  alt="Ảnh đính kèm hội thoại"
                                  style={{
                                    display: 'block',
                                    maxWidth: '100%',
                                    maxHeight: '220px',
                                    objectFit: 'cover'
                                  }}
                                />
                                <div
                                  style={{
                                    position: 'absolute',
                                    right: '8px',
                                    bottom: '8px',
                                    backgroundColor: 'rgba(44, 38, 33, 0.75)',
                                    color: '#FAF8F5',
                                    borderRadius: '6px',
                                    padding: '3px 7px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    fontSize: '11px'
                                  }}
                                >
                                  <ZoomIn size={12} strokeWidth={1.7} /> Phóng to
                                </div>
                              </div>
                            )}

                            {m.message && (
                              <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                                {m.message}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      <div ref={chatEndRef} />
                    </div>

                    {/* Khung xem trước ảnh của nhân viên CSKH trước khi gửi */}
                    {previewUrl && (
                      <div
                        style={{
                          marginTop: '12px',
                          padding: '9px 13px',
                          backgroundColor: '#F3EFEA',
                          border: '1px solid #DFD7CC',
                          borderRadius: '10px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '12px'
                        }}
                      >
                        <div style={{ position: 'relative', display: 'inline-block' }}>
                          <img
                            src={previewUrl}
                            alt="Ảnh phản hồi"
                            style={{
                              width: '54px',
                              height: '54px',
                              objectFit: 'cover',
                              borderRadius: '8px',
                              border: '1px solid #8C6D53'
                            }}
                          />
                          <button
                            type="button"
                            onClick={clearSelectedImage}
                            title="Hủy ảnh"
                            style={{
                              position: 'absolute',
                              top: '-6px',
                              right: '-6px',
                              width: '19px',
                              height: '19px',
                              borderRadius: '50%',
                              backgroundColor: '#2C2621',
                              color: '#FAF8F5',
                              border: '1px solid #FAF8F5',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              padding: 0
                            }}
                          >
                            <X size={11} strokeWidth={1.8} />
                          </button>
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ color: '#5C4D3C', fontSize: '12px', fontWeight: 600 }}>
                            Ảnh minh họa sẵn sàng gửi khách hàng
                          </div>
                          <div
                            style={{
                              color: '#6E655D',
                              fontSize: '11.5px',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {selectedFile?.name}
                          </div>
                        </div>
                      </div>
                    )}

                    <form
                      onSubmit={handleSendChatReply}
                      style={{ display: 'flex', gap: '10px', marginTop: '14px', alignItems: 'center' }}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => handleSelectImage(e.target.files?.[0])}
                        style={{ display: 'none' }}
                      />

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={sendingChat}
                        title="Đính kèm hình ảnh hướng dẫn / xác nhận tình trạng"
                        style={{
                          backgroundColor: '#F3EFEA',
                          color: '#5C4D3C',
                          border: '1px solid #DFD7CC',
                          padding: '10px 12px',
                          borderRadius: '10px',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}
                      >
                        <ImagePlus size={17} strokeWidth={1.6} />
                      </button>

                      <input
                        type="text"
                        placeholder="Gõ tin nhắn phản hồi hoặc dán ảnh (Ctrl+V)..."
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        onPaste={handlePasteImage}
                        className="fc-input-clean"
                        style={{ flex: 1 }}
                      />

                      <button
                        type="submit"
                        disabled={sendingChat || (!replyText.trim() && !selectedFile)}
                        className="fc-btn-dark"
                      >
                        <Send size={14} strokeWidth={1.7} />
                        <span>{sendingChat ? 'Đang gửi...' : 'Gửi Phản Hồi'}</span>
                      </button>
                    </form>
                  </>
                ) : (
                  <p style={{ color: '#9A9086', textAlign: 'center', margin: 'auto', fontSize: '13.5px' }}>
                    Chọn một cuộc trò chuyện bên trái để bắt đầu hỗ trợ.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* ===================================================================== */}
          {/* TAB 2: TỔNG HỢP & PHẢN HỒI ĐÁNH GIÁ SẢN PHẨM                         */}
          {/* ===================================================================== */}
          {activeTab === 'reviews' && (
            <div className="fc-reviews-panel">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '20px',
                  paddingBottom: '14px',
                  borderBottom: '1px solid #EAE4DC',
                  flexWrap: 'wrap',
                  gap: '12px'
                }}
              >
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setReviewFilter('ALL')}
                    className={`fc-tab-pill ${reviewFilter === 'ALL' ? 'active' : ''}`}
                    style={{ padding: '7px 14px', fontSize: '12.5px' }}
                  >
                    Tất cả đánh giá ({reviews.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setReviewFilter('UNREPLIED')}
                    style={{
                      padding: '7px 14px',
                      borderRadius: '10px',
                      border: reviewFilter === 'UNREPLIED' ? '1px solid #9E3B33' : '1px solid #DFD7CC',
                      backgroundColor: reviewFilter === 'UNREPLIED' ? '#FAF3F2' : '#FFFFFF',
                      color: reviewFilter === 'UNREPLIED' ? '#9E3B33' : '#6E655D',
                      fontWeight: 600,
                      fontSize: '12.5px',
                      cursor: 'pointer'
                    }}
                  >
                    Chưa phản hồi ({unrepliedCount})
                  </button>

                  <button
                    type="button"
                    onClick={() => setReviewFilter('LOW_RATING')}
                    style={{
                      padding: '7px 14px',
                      borderRadius: '10px',
                      border: reviewFilter === 'LOW_RATING' ? '1px solid #8A6327' : '1px solid #DFD7CC',
                      backgroundColor: reviewFilter === 'LOW_RATING' ? '#F7F1E3' : '#FFFFFF',
                      color: reviewFilter === 'LOW_RATING' ? '#8A6327' : '#6E655D',
                      fontWeight: 600,
                      fontSize: '12.5px',
                      cursor: 'pointer'
                    }}
                  >
                    Đánh giá thấp (1 – 3 sao)
                  </button>
                </div>

                <span style={{ color: '#9A9086', fontSize: '12px' }}>
                  Sắp xếp theo hoạt động &amp; phản hồi mới nhất
                </span>
              </div>

              {loadingReviews ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: '10px 0' }}>
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="fc-skeleton-line" style={{ height: '90px', borderRadius: '14px' }} />
                  ))}
                </div>
              ) : reviews.length === 0 ? (
                <p style={{ color: '#9A9086', textAlign: 'center', padding: '48px 20px', fontSize: '13.5px' }}>
                  Không có bài đánh giá nào phù hợp với bộ lọc hiện tại.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                  {reviews.map((rev) => (
                    <div
                      key={rev.id}
                      className={`fc-review-card ${rev.needs_reply ? 'needs-reply' : ''}`}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          borderBottom: '1px solid #EAE4DC',
                          paddingBottom: '12px',
                          marginBottom: '12px',
                          flexWrap: 'wrap',
                          gap: '10px'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <img
                            src={getImageUrl(rev.product_image, true)}
                            alt={rev.product_name}
                            style={{
                              width: '44px',
                              height: '44px',
                              borderRadius: '8px',
                              objectFit: 'cover',
                              border: '1px solid #EAE4DC'
                            }}
                          />
                          <div>
                            <div style={{ color: '#2C2621', fontWeight: 600, fontSize: '14px' }}>
                              {rev.product_name}
                            </div>
                            <div style={{ color: '#9A9086', fontSize: '11.5px', marginTop: '2px' }}>
                              Đăng lúc: {rev.created_at} · Cập nhật cuối:{' '}
                              <strong style={{ color: '#6E655D' }}>{rev.last_activity_at}</strong>
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          {rev.needs_reply ? (
                            <span
                              style={{
                                backgroundColor: '#FAF3F2',
                                color: '#9E3B33',
                                border: '1px solid #EBD3D0',
                                padding: '4px 11px',
                                borderRadius: '999px',
                                fontSize: '11.5px',
                                fontWeight: 600
                              }}
                            >
                              Chưa phản hồi
                            </span>
                          ) : (
                            <span
                              style={{
                                backgroundColor: '#EEF2EC',
                                color: '#4A6344',
                                border: '1px solid #D5E0D2',
                                padding: '4px 11px',
                                borderRadius: '999px',
                                fontSize: '11.5px',
                                fontWeight: 600
                              }}
                            >
                              Đã phản hồi
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => navigate(`/products/${rev.product_id}?reviewId=${rev.id}`)}
                            style={{
                              backgroundColor: '#F3EFEA',
                              color: '#2C2621',
                              border: '1px solid #DFD7CC',
                              padding: '6px 12px',
                              borderRadius: '8px',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px'
                            }}
                          >
                            <ExternalLink size={13} strokeWidth={1.6} />
                            <span>Xem trên trang SP</span>
                          </button>
                        </div>
                      </div>

                      <div
                        style={{
                          backgroundColor: '#FAF8F5',
                          border: '1px solid #EAE4DC',
                          padding: '13px 15px',
                          borderRadius: '10px'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                          <strong style={{ color: '#2C2621', fontSize: '13.5px' }}>{rev.user_name}</strong>
                          <div style={{ display: 'flex', gap: '2px' }}>
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star
                                key={s}
                                size={13}
                                strokeWidth={1.6}
                                fill={s <= rev.rating ? '#B8894A' : 'none'}
                                color="#B8894A"
                              />
                            ))}
                          </div>
                        </div>
                        <p style={{ color: '#2C2621', fontSize: '13.5px', margin: 0, lineHeight: '1.55' }}>
                          {rev.comment}
                        </p>
                        {rev.image_url && (
                          <img
                            src={getImageUrl(rev.image_url, false)}
                            alt="Ảnh khách gửi"
                            style={{
                              width: '92px',
                              height: '72px',
                              objectFit: 'cover',
                              borderRadius: '8px',
                              marginTop: '9px',
                              border: '1px solid #DFD7CC',
                              cursor: 'zoom-in'
                            }}
                            onClick={() => setLightboxUrl(getImageUrl(rev.image_url, false))}
                          />
                        )}
                      </div>

                      {rev.replies && rev.replies.length > 0 && (
                        <div
                          style={{
                            marginLeft: '24px',
                            marginTop: '11px',
                            paddingLeft: '14px',
                            borderLeft: '2px solid #8C6D53',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px'
                          }}
                        >
                          {rev.replies.map((rep) => {
                            const isCSKH = rep.sender_role === 'CSKH';
                            return (
                              <div
                                key={rep.id}
                                style={{
                                  backgroundColor: isCSKH ? '#F3EFEA' : '#FAF8F5',
                                  border: '1px solid #EAE4DC',
                                  borderRadius: '10px',
                                  padding: '10px 13px'
                                }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                                  <span
                                    style={{
                                      fontSize: '12px',
                                      fontWeight: 600,
                                      color: isCSKH ? '#735740' : '#2C2621',
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '6px'
                                    }}
                                  >
                                    <span>{rep.sender_name}</span>
                                    {isCSKH && (
                                      <span
                                        style={{
                                          backgroundColor: '#E6DDD0',
                                          color: '#5C4D3C',
                                          fontSize: '10px',
                                          padding: '1px 6px',
                                          borderRadius: '999px'
                                        }}
                                      >
                                        CSKH
                                      </span>
                                    )}
                                  </span>
                                  <span style={{ color: '#9A9086', fontSize: '11px' }}>{rep.created_at}</span>
                                </div>
                                <p style={{ color: '#2C2621', fontSize: '13px', margin: 0, lineHeight: 1.5 }}>
                                  {rep.message}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div style={{ marginLeft: '24px', marginTop: '12px' }}>
                        <div style={{ display: 'flex', gap: '6px', marginBottom: '8px', flexWrap: 'wrap' }}>
                          {QUICK_REPLIES.map((qr, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => applyQuickReply(rev.id, qr)}
                              style={{
                                backgroundColor: '#F3EFEA',
                                color: '#5C4D3C',
                                border: '1px solid #DFD7CC',
                                borderRadius: '999px',
                                padding: '4px 11px',
                                fontSize: '11.5px',
                                cursor: 'pointer'
                              }}
                            >
                              Mẫu {idx + 1}: {qr.slice(0, 40)}...
                            </button>
                          ))}
                        </div>

                        <form
                          onSubmit={(e) => handleReviewReplySubmit(e, rev.id)}
                          style={{ display: 'flex', gap: '8px' }}
                        >
                          <input
                            type="text"
                            placeholder="Nhập nội dung CSKH phản hồi dưới bài đánh giá này..."
                            value={reviewReplyInputs[rev.id] || ''}
                            onChange={(e) =>
                              setReviewReplyInputs((prev) => ({ ...prev, [rev.id]: e.target.value }))
                            }
                            className="fc-input-clean"
                            style={{ flex: 1 }}
                          />
                          <button
                            type="submit"
                            disabled={submittingReviewId === rev.id}
                            className="fc-btn-dark"
                          >
                            <Send size={13} strokeWidth={1.7} />
                            <span>{submittingReviewId === rev.id ? 'Đang gửi...' : 'Phản hồi'}</span>
                          </button>
                        </form>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* MODAL PHÓNG TO ẢNH (LIGHTBOX) CHO NHÂN VIÊN CSKH */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl('')}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(44, 38, 33, 0.88)',
            backdropFilter: 'blur(4px)',
            zIndex: 2500,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px'
          }}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl('')}
            aria-label="Đóng ảnh phóng to"
            style={{
              position: 'absolute',
              top: '20px',
              right: '20px',
              backgroundColor: '#FAF8F5',
              color: '#2C2621',
              border: '1px solid #EAE4DC',
              borderRadius: '50%',
              width: '38px',
              height: '38px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer'
            }}
          >
            <X size={18} strokeWidth={1.6} />
          </button>
          <img
            src={lightboxUrl}
            alt="Phóng to ảnh kiểm tra CSKH"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '92vw',
              maxHeight: '88vh',
              objectFit: 'contain',
              borderRadius: '12px',
              boxShadow: '0 18px 48px rgba(0, 0, 0, 0.45)'
            }}
          />
        </div>
      )}
    </>
  );
}