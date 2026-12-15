import React, { useState, useEffect, useRef } from 'react';
import axiosClient from '../api/axiosClient';
import { Send, X } from 'lucide-react';
import { Link } from 'react-router-dom';

const QUICK_PROMPTS = [
  'Sofa phong cách Japandi',
  'Phong cách Industrial thì sao?',
  'Sofa phong cách Scandinavian',
  'Tư vấn phối màu phòng khách'
];

export default function KtsAssistantModal({ isOpen, onClose }) {
  const [messages, setMessages] = useState([
    {
      sender: 'bot',
      text: 'Xin chào! Tôi là Kiến Trúc Sư AI của Furniture AI Store. Bạn cần tư vấn phong cách nội thất, chất liệu bọc da/nỉ hay gợi ý phối màu cho không gian nào?'
    }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [suggestedProducts, setSuggestedProducts] = useState([]);
  const chatEndRef = useRef(null);

  const isAuthenticated = Boolean(
    localStorage.getItem('access_token') && localStorage.getItem('user_info')
  );

  useEffect(() => {
    if (isOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, loading, isOpen]);

  if (!isOpen) return null;

  const sendMessage = async (textToSend) => {
    const msg = textToSend.trim();
    if (!msg || loading || !isAuthenticated) return;

    const newMessages = [...messages, { sender: 'user', text: msg }];
    setMessages(newMessages);
    setInput('');
    setLoading(true);

    try {
      const res = await axiosClient.post('/ai-assistant/chat-kts', {
        message: msg,
        history: newMessages
      });

      if (res.data?.success) {
        setMessages((prev) => [...prev, { sender: 'bot', text: res.data.reply }]);
        if (res.data.suggested_products) {
          setSuggestedProducts(res.data.suggested_products);
        }
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          sender: 'bot',
          text: 'Xin lỗi, trợ lý Kiến Trúc Sư AI đang tạm gián đoạn kết nối. Bạn vui lòng thử lại sau giây lát.'
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    sendMessage(input);
  };

  return (
    <>
      <style>{`
        .fc-kts-widget {
          position: fixed;
          bottom: 24px;
          right: 24px;
          width: 410px;
          max-width: calc(100vw - 32px);
          background-color: #FAF8F5;
          color: #2C2621;
          border-radius: 18px;
          border: 1px solid #EAE4DC;
          box-shadow: 0 18px 44px rgba(44, 38, 33, 0.14);
          z-index: 1000;
          overflow: hidden;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          animation: fcWidgetSlideUp 0.35s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        @keyframes fcWidgetSlideUp {
          from { opacity: 0; transform: translateY(14px) scale(0.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes fcMsgIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes fcKtsShimmer {
          0% { background-position: -320px 0; }
          100% { background-position: 320px 0; }
        }

        .fc-kts-header {
          background-color: #F3EFEA;
          padding: 15px 18px;
          border-bottom: 1px solid #EAE4DC;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
        }

        .fc-kts-kicker {
          font-size: 10.5px;
          font-weight: 600;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #8C6D53;
          margin-bottom: 2px;
        }

        .fc-kts-title {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 20px;
          font-weight: 600;
          color: #2C2621;
          line-height: 1.2;
          margin: 0;
        }

        .fc-kts-close {
          width: 32px;
          height: 32px;
          border-radius: 50%;
          background-color: transparent;
          border: 1px solid transparent;
          color: #6E655D;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: background-color 0.2s ease, color 0.2s ease, border-color 0.2s ease;
        }

        .fc-kts-close:hover {
          background-color: #FFFFFF;
          border-color: #DFD7CC;
          color: #2C2621;
        }

        .fc-kts-messages {
          height: 315px;
          padding: 16px 18px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 10px;
          background-color: #FAF8F5;
        }

        .fc-kts-messages::-webkit-scrollbar {
          width: 5px;
        }

        .fc-kts-messages::-webkit-scrollbar-thumb {
          background-color: #DFD7CC;
          border-radius: 999px;
        }

        .fc-kts-bubble {
          max-width: 84%;
          padding: 10px 14px;
          font-size: 13px;
          line-height: 1.55;
          white-space: pre-line;
          animation: fcMsgIn 0.28s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-kts-bubble.bot {
          align-self: flex-start;
          background-color: #FFFFFF;
          color: #2C2621;
          border: 1px solid #EAE4DC;
          border-radius: 14px 14px 14px 4px;
          box-shadow: 0 2px 8px rgba(44, 38, 33, 0.03);
        }

        .fc-kts-bubble.user {
          align-self: flex-end;
          background-color: #2C2621;
          color: #FAF8F5;
          border-radius: 14px 14px 4px 14px;
        }

        .fc-kts-skeleton-card {
          align-self: flex-start;
          width: 74%;
          background-color: #FFFFFF;
          border: 1px solid #EAE4DC;
          border-radius: 14px 14px 14px 4px;
          padding: 12px 14px;
          display: flex;
          flex-direction: column;
          gap: 7px;
        }

        .fc-kts-skeleton-line {
          height: 10px;
          border-radius: 999px;
          background: linear-gradient(90deg, #F3EFEA 25%, #FAF8F5 50%, #F3EFEA 75%);
          background-size: 640px 100%;
          animation: fcKtsShimmer 1.4s infinite linear;
        }

        .fc-kts-prompts {
          padding: 9px 14px;
          background-color: #F6F2EC;
          border-top: 1px solid #EAE4DC;
          display: flex;
          gap: 6px;
          overflow-x: auto;
        }

        .fc-kts-prompts::-webkit-scrollbar {
          display: none;
        }

        .fc-kts-chip {
          background-color: #FFFFFF;
          color: #5C4D3C;
          border: 1px solid #DFD7CC;
          padding: 5px 11px;
          border-radius: 999px;
          font-size: 11.5px;
          font-weight: 500;
          cursor: pointer;
          white-space: nowrap;
          transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;
        }

        .fc-kts-chip:hover:not(:disabled) {
          background-color: #EFE9E0;
          border-color: #C9BEB0;
          color: #2C2621;
        }

        .fc-kts-chip:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .fc-kts-products {
          padding: 10px 14px 12px;
          background-color: #F3EFEA;
          border-top: 1px solid #EAE4DC;
        }

        .fc-kts-products-label {
          font-size: 10.5px;
          font-weight: 600;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: #8C6D53;
          margin-bottom: 8px;
        }

        .fc-kts-product-card {
          background-color: #FFFFFF;
          color: #2C2621;
          text-decoration: none;
          padding: 8px 10px;
          border-radius: 10px;
          font-size: 12px;
          border: 1px solid #EAE4DC;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1),
                      border-color 0.25s ease,
                      box-shadow 0.25s ease;
        }

        .fc-kts-product-card:hover {
          transform: translateY(-2px);
          border-color: #C9BEB0;
          box-shadow: 0 6px 16px rgba(44, 38, 33, 0.06);
        }

        .fc-kts-form {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 11px 14px;
          border-top: 1px solid #EAE4DC;
          background-color: #FFFFFF;
        }

        .fc-kts-input {
          flex: 1;
          padding: 9px 12px;
          border-radius: 10px;
          border: 1px solid #DFD7CC;
          background-color: #FAF8F5;
          color: #2C2621;
          font-size: 13px;
          outline: none;
          transition: border-color 0.2s ease, background-color 0.2s ease;
        }

        .fc-kts-input::placeholder {
          color: #9A9086;
        }

        .fc-kts-input:focus {
          border-color: #8C6D53;
          background-color: #FFFFFF;
        }

        .fc-kts-send {
          width: 38px;
          height: 38px;
          border-radius: 10px;
          background-color: #2C2621;
          color: #FAF8F5;
          border: none;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          flex-shrink: 0;
          transition: background-color 0.2s ease, transform 0.15s ease, opacity 0.2s ease;
        }

        .fc-kts-send:hover:not(:disabled) {
          background-color: #433A33;
        }

        .fc-kts-send:active:not(:disabled) {
          transform: scale(0.96);
        }

        .fc-kts-send:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .fc-kts-auth-cta {
          display: block;
          text-align: center;
          background-color: #2C2621;
          color: #FAF8F5;
          padding: 11px 16px;
          border-radius: 10px;
          text-decoration: none;
          font-size: 13.5px;
          font-weight: 500;
          transition: background-color 0.2s ease, transform 0.15s ease;
        }

        .fc-kts-auth-cta:hover {
          background-color: #433A33;
        }
      `}</style>

      {!isAuthenticated ? (
        <div className="fc-kts-widget" style={{ width: '360px', padding: '22px 24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <span className="fc-kts-kicker" style={{ marginBottom: 0 }}>
              Kiến Trúc Sư AI
            </span>
            <button type="button" onClick={onClose} className="fc-kts-close" aria-label="Đóng">
              <X size={16} strokeWidth={1.6} />
            </button>
          </div>
          <h3 className="fc-kts-title" style={{ fontSize: '22px', marginBottom: '8px' }}>
            Yêu cầu đăng nhập
          </h3>
          <p style={{ margin: '0 0 18px', fontSize: '13.5px', lineHeight: 1.6, color: '#6E655D' }}>
            Vui lòng đăng nhập tài khoản thành viên để trò chuyện cùng Kiến Trúc Sư AI và nhận gợi ý nội thất cá nhân hóa.
          </p>
          <Link to="/login" onClick={onClose} className="fc-kts-auth-cta">
            Đăng nhập ngay
          </Link>
        </div>
      ) : (
        <div className="fc-kts-widget" role="dialog" aria-label="Kiến Trúc Sư AI">
          {/* Header */}
          <div className="fc-kts-header">
            <div>
              <div className="fc-kts-kicker">Furniture AI Store · Tư vấn thiết kế</div>
              <h3 className="fc-kts-title">Kiến Trúc Sư AI</h3>
            </div>
            <button type="button" onClick={onClose} className="fc-kts-close" aria-label="Đóng khung tư vấn">
              <X size={16} strokeWidth={1.6} />
            </button>
          </div>

          {/* Danh sách tin nhắn */}
          <div className="fc-kts-messages">
            {messages.map((m, idx) => (
              <div key={idx} className={`fc-kts-bubble ${m.sender === 'user' ? 'user' : 'bot'}`}>
                {m.text}
              </div>
            ))}

            {loading && (
              <div className="fc-kts-skeleton-card" aria-label="Đang phân tích phương án nội thất">
                <div className="fc-kts-skeleton-line" style={{ width: '88%' }} />
                <div className="fc-kts-skeleton-line" style={{ width: '64%' }} />
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Gợi ý câu hỏi nhanh */}
          <div className="fc-kts-prompts">
            {QUICK_PROMPTS.map((promptText, i) => (
              <button
                key={i}
                type="button"
                disabled={loading}
                onClick={() => sendMessage(promptText)}
                className="fc-kts-chip"
              >
                {promptText}
              </button>
            ))}
          </div>

          {/* Sản phẩm gợi ý từ Catalog */}
          {suggestedProducts.length > 0 && (
            <div className="fc-kts-products">
              <div className="fc-kts-products-label">Thiết kế gợi ý từ bộ sưu tập</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                {suggestedProducts.map((p) => (
                  <Link
                    key={p.id}
                    to={`/products/${p.id}`}
                    onClick={onClose}
                    className="fc-kts-product-card"
                  >
                    <div
                      style={{
                        fontWeight: 600,
                        color: '#2C2621',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {p.name}
                    </div>
                    <div style={{ color: '#735740', fontWeight: 600, fontSize: '11.5px', marginTop: '3px' }}>
                      {Number(p.price).toLocaleString('vi-VN')} VNĐ
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Khung nhập câu hỏi */}
          <form onSubmit={handleFormSubmit} className="fc-kts-form">
            <input
              type="text"
              placeholder="Hỏi về phong cách, phối màu, chất liệu..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="fc-kts-input"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="fc-kts-send"
              aria-label="Gửi câu hỏi"
            >
              <Send size={15} strokeWidth={1.7} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}