import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { X, Send, ImagePlus, ZoomIn, Lock } from 'lucide-react';

const getServerOrigin = () => {
  const base = axiosClient.defaults?.baseURL || 'http://127.0.0.1:8005';
  return base.replace(/\/api(\/v\d+)?\/?$/i, '').replace(/\/$/, '');
};

const resolveMediaUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('http') || url.startsWith('blob:') || url.startsWith('data:')) return url;
  return `${getServerOrigin()}${url.startsWith('/') ? '' : '/'}${url}`;
};

const isVideoAsset = (url = '', mimeType = '') => {
  if (mimeType && mimeType.startsWith('video/')) return true;
  return /\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url);
};

export default function CskhSupportModal({ isOpen, onClose }) {
  const [activeTab, setActiveTab] = useState('chat'); // 'chat' | 'policy'
  const [userPhone, setUserPhone] = useState('');
  const [customerName, setCustomerName] = useState('Khách hàng');
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [lightboxMedia, setLightboxMedia] = useState({ url: '', isVideo: false });
  const [sending, setSending] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);

  const isAuthenticated = Boolean(
    localStorage.getItem('access_token') && localStorage.getItem('user_info')
  );

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 3400);
  };

  useEffect(() => {
    if (!isOpen || !isAuthenticated) return;
    const userStr = localStorage.getItem('user_info');
    if (userStr) {
      try {
        const u = JSON.parse(userStr) || {};
        const cachedPhone = String(u.phone_number || u.phone || '').trim();
        if (cachedPhone) setUserPhone(cachedPhone);
        if (u.full_name || u.email) {
          setCustomerName(u.full_name || u.email);
        }
      } catch (e) {}
    }
  }, [isOpen, isAuthenticated]);

  const fetchMessages = async (isInitial = false) => {
    if (!isAuthenticated) return;
    if (isInitial && !userPhone.trim()) {
      setLoadingProfile(true);
    }
    try {
      const res = await axiosClient.get('/cskh/live-chat/messages');
      if (res.data?.success) {
        const dbLockedPhone = String(res.data.locked_phone || '').trim();
        if (dbLockedPhone) {
          setUserPhone(dbLockedPhone);
          try {
            const raw = localStorage.getItem('user_info');
            if (raw) {
              const parsed = JSON.parse(raw);
              if (parsed.phone_number !== dbLockedPhone) {
                parsed.phone_number = dbLockedPhone;
                localStorage.setItem('user_info', JSON.stringify(parsed));
              }
            }
          } catch (e) {}
        }
        setMessages(Array.isArray(res.data.data) ? res.data.data : []);
      }
    } catch (err) {
      console.error('Lỗi nạp tin nhắn CSKH:', err);
    } finally {
      if (isInitial) setLoadingProfile(false);
    }
  };

  useEffect(() => {
    if (isOpen && isAuthenticated && activeTab === 'chat') {
      fetchMessages(true);
      const timer = setInterval(() => fetchMessages(false), 4000);
      return () => clearInterval(timer);
    }
  }, [isOpen, isAuthenticated, activeTab]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleSelectMedia = (file) => {
    if (!file) return;
    const isImg = file.type.startsWith('image/');
    const isVid = file.type.startsWith('video/');

    if (!isImg && !isVid) {
      showToast('Vui lòng chỉ chọn tệp hình ảnh (JPG, PNG, WEBP) hoặc video (MP4, WEBM).');
      return;
    }

    const maxBytes = isVid ? 25 * 1024 * 1024 : 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      showToast(isVid ? 'Dung lượng video tối đa là 25MB.' : 'Dung lượng ảnh tối đa là 5MB.');
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const clearSelectedMedia = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handlePasteMedia = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/') || item.type.startsWith('video/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          handleSelectMedia(file);
          break;
        }
      }
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    const lockedPhone = userPhone.trim();
    if (!isAuthenticated) return;
    if (!lockedPhone) {
      showToast('Tài khoản của bạn chưa có số điện thoại trong hệ thống. Vui lòng cập nhật hồ sơ trước khi nhắn tin.');
      return;
    }
    if (!inputText.trim() && !selectedFile) return;

    setSending(true);
    try {
      let uploadedMediaUrl = null;

      if (selectedFile) {
        const formData = new FormData();
        formData.append('file', selectedFile);

        const uploadRes = await axiosClient.post('/cskh/live-chat/upload-image', formData, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });
        const returnedUrl = uploadRes.data?.image_url || uploadRes.data?.video_url || uploadRes.data?.url;
        if (!uploadRes.data?.success || !returnedUrl) {
          throw new Error('Không thể tải tệp đính kèm lên máy chủ.');
        }
        uploadedMediaUrl = returnedUrl;
      }

      const res = await axiosClient.post('/cskh/live-chat/send', {
        user_phone: lockedPhone,
        customer_name: customerName,
        sender: 'USER',
        message: inputText.trim(),
        image_url: uploadedMediaUrl
      });

      if (res.data?.success) {
        setInputText('');
        clearSelectedMedia();
        fetchMessages(false);
      }
    } catch (err) {
      showToast('Lỗi gửi tin nhắn: ' + (err.response?.data?.detail || err.message));
    } finally {
      setSending(false);
    }
  };

  if (!isOpen) return null;

  const selectedIsVideo = isVideoAsset(selectedFile?.name || '', selectedFile?.type || '');
  const hasLockedPhone = Boolean(userPhone.trim());

  return (
    <>
      <style>{`
        .fc-cskh-widget {
          position: fixed;
          bottom: 24px;
          left: 24px;
          width: 396px;
          max-width: calc(100vw - 32px);
          background-color: #FAF8F5;
          color: #2C2621;
          border: 1px solid #EAE4DC;
          border-radius: 18px;
          box-shadow: 0 18px 44px rgba(44, 38, 33, 0.14);
          overflow: hidden;
          z-index: 1100;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          animation: fcCskhSlideUp 0.35s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        @keyframes fcCskhSlideUp {
          from { opacity: 0; transform: translateY(14px) scale(0.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        @keyframes fcCskhMsgIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes fcCskhToastIn {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .fc-cskh-header {
          background-color: #F3EFEA;
          padding: 15px 18px;
          border-bottom: 1px solid #EAE4DC;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
        }

        .fc-cskh-kicker {
          font-size: 10.5px;
          font-weight: 600;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #8C6D53;
          margin-bottom: 2px;
        }

        .fc-cskh-title {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 20px;
          font-weight: 600;
          color: #2C2621;
          line-height: 1.2;
          margin: 0;
        }

        .fc-cskh-close {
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

        .fc-cskh-close:hover {
          background-color: #FFFFFF;
          border-color: #DFD7CC;
          color: #2C2621;
        }

        .fc-cskh-tabs {
          display: flex;
          background-color: #F6F2EC;
          border-bottom: 1px solid #EAE4DC;
        }

        .fc-cskh-tab {
          flex: 1;
          padding: 11px 12px;
          border: none;
          border-bottom: 2px solid transparent;
          background-color: transparent;
          color: #6E655D;
          font-size: 12.5px;
          font-weight: 500;
          cursor: pointer;
          transition: color 0.2s ease, border-color 0.2s ease, background-color 0.2s ease;
        }

        .fc-cskh-tab:hover {
          color: #2C2621;
          background-color: rgba(255, 255, 255, 0.45);
        }

        .fc-cskh-tab.active {
          color: #2C2621;
          font-weight: 600;
          border-bottom-color: #8C6D53;
          background-color: #FAF8F5;
        }

        .fc-cskh-phonebar {
          padding: 9px 16px;
          background-color: #FFFFFF;
          border-bottom: 1px solid #EAE4DC;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }

        .fc-cskh-phone-locked {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 10px;
          border-radius: 8px;
          border: 1px solid #E5DDD2;
          background-color: #F5F1EB;
          color: #2C2621;
          font-size: 12.5px;
          font-weight: 600;
          letter-spacing: 0.02em;
          user-select: none;
        }

        .fc-cskh-messages {
          flex: 1;
          padding: 16px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 11px;
          background-color: #FAF8F5;
        }

        .fc-cskh-messages::-webkit-scrollbar {
          width: 5px;
        }

        .fc-cskh-messages::-webkit-scrollbar-thumb {
          background-color: #DFD7CC;
          border-radius: 999px;
        }

        .fc-cskh-bubble {
          max-width: 82%;
          padding: 10px 14px;
          font-size: 13px;
          line-height: 1.5;
          animation: fcCskhMsgIn 0.28s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        .fc-cskh-bubble.customer {
          align-self: flex-end;
          background-color: #2C2621;
          color: #FAF8F5;
          border-radius: 14px 14px 4px 14px;
        }

        .fc-cskh-bubble.staff {
          align-self: flex-start;
          background-color: #FFFFFF;
          color: #2C2621;
          border: 1px solid #EAE4DC;
          border-radius: 14px 14px 14px 4px;
          box-shadow: 0 2px 8px rgba(44, 38, 33, 0.03);
        }

        .fc-cskh-preview-bar {
          padding: 10px 14px;
          background-color: #F3EFEA;
          border-top: 1px solid #EAE4DC;
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .fc-cskh-form {
          padding: 11px 14px;
          background-color: #FFFFFF;
          border-top: 1px solid #EAE4DC;
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .fc-cskh-media-btn {
          width: 38px;
          height: 38px;
          border-radius: 10px;
          background-color: #F3EFEA;
          color: #5C4D3C;
          border: 1px solid #DFD7CC;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          flex-shrink: 0;
          transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;
        }

        .fc-cskh-media-btn:hover:not(:disabled) {
          background-color: #EFE9E0;
          border-color: #8C6D53;
          color: #2C2621;
        }

        .fc-cskh-media-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .fc-cskh-input {
          flex: 1;
          min-width: 0;
          padding: 9px 12px;
          border-radius: 10px;
          border: 1px solid #DFD7CC;
          background-color: #FAF8F5;
          color: #2C2621;
          font-size: 13px;
          outline: none;
          transition: border-color 0.2s ease, background-color 0.2s ease;
        }

        .fc-cskh-input::placeholder {
          color: #9A9086;
        }

        .fc-cskh-input:focus {
          border-color: #8C6D53;
          background-color: #FFFFFF;
        }

        .fc-cskh-send {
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

        .fc-cskh-send:hover:not(:disabled) {
          background-color: #433A33;
        }

        .fc-cskh-send:active:not(:disabled) {
          transform: scale(0.96);
        }

        .fc-cskh-send:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .fc-cskh-toast {
          position: fixed;
          bottom: 24px;
          right: 24px;
          background-color: #2C2621;
          color: #FAF8F5;
          border: 1px solid #433A33;
          padding: 11px 16px;
          border-radius: 12px;
          font-size: 13px;
          box-shadow: 0 12px 30px rgba(44, 38, 33, 0.18);
          z-index: 2100;
          max-width: 340px;
          animation: fcCskhToastIn 0.25s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
      `}</style>

      {toastMsg && <div className="fc-cskh-toast">{toastMsg}</div>}

      {!isAuthenticated ? (
        <div className="fc-cskh-widget" style={{ width: '360px', padding: '22px 24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <span className="fc-cskh-kicker" style={{ marginBottom: 0 }}>
              Hỗ trợ trực tuyến
            </span>
            <button type="button" onClick={onClose} className="fc-cskh-close" aria-label="Đóng">
              <X size={16} strokeWidth={1.6} />
            </button>
          </div>
          <h3 className="fc-cskh-title" style={{ fontSize: '22px', marginBottom: '8px' }}>
            Yêu cầu đăng nhập
          </h3>
          <p style={{ margin: '0 0 18px', fontSize: '13.5px', lineHeight: 1.6, color: '#6E655D' }}>
            Vui lòng đăng nhập tài khoản thành viên để nhắn tin trực tiếp với chuyên viên CSKH và gửi hình ảnh, video hỗ trợ đổi trả.
          </p>
          <Link
            to="/login"
            onClick={onClose}
            style={{
              display: 'block',
              textAlign: 'center',
              backgroundColor: '#2C2621',
              color: '#FAF8F5',
              padding: '11px 16px',
              borderRadius: '10px',
              textDecoration: 'none',
              fontSize: '13.5px',
              fontWeight: 500
            }}
          >
            Đăng nhập ngay
          </Link>
        </div>
      ) : (
        <div
          className="fc-cskh-widget"
          style={{
            height: '535px',
            display: 'flex',
            flexDirection: 'column'
          }}
          role="dialog"
          aria-label="Trung Tâm Hỗ Trợ CSKH Trực Tuyến"
        >
          {/* Header */}
          <div className="fc-cskh-header">
            <div>
              <div className="fc-cskh-kicker">Furniture AI Store · Chăm sóc khách hàng</div>
              <h3 className="fc-cskh-title">Hỗ Trợ Trực Tuyến</h3>
            </div>
            <button type="button" onClick={onClose} className="fc-cskh-close" aria-label="Đóng khung hỗ trợ">
              <X size={16} strokeWidth={1.6} />
            </button>
          </div>

          {/* Tabs */}
          <div className="fc-cskh-tabs">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`fc-cskh-tab ${activeTab === 'chat' ? 'active' : ''}`}
            >
              Live Chat CSKH
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('policy')}
              className={`fc-cskh-tab ${activeTab === 'policy' ? 'active' : ''}`}
            >
              Chính Sách Đổi Trả
            </button>
          </div>

          {activeTab === 'chat' ? (
            <>
              {/* Hiển thị SĐT đã khóa cứng theo tài khoản CSDL */}
              <div className="fc-cskh-phonebar">
                <span style={{ color: '#6E655D', fontSize: '12px', fontWeight: 500, whiteSpace: 'nowrap' }}>
                  SĐT tài khoản:
                </span>
                {hasLockedPhone ? (
                  <div
                    className="fc-cskh-phone-locked"
                    title="Số điện thoại được cố định theo tài khoản của bạn để bảo mật hội thoại"
                  >
                    <Lock size={12} strokeWidth={1.8} color="#8C6D53" />
                    <span>{userPhone}</span>
                  </div>
                ) : (
                  <span style={{ color: '#6E655D', fontSize: '12px', fontWeight: 500 }}>
                    {loadingProfile ? 'Đang đồng bộ...' : 'Chưa cập nhật SĐT'}
                  </span>
                )}
              </div>

              {/* Luồng tin nhắn */}
              <div className="fc-cskh-messages">
                {!hasLockedPhone ? (
                  <div
                    style={{
                      color: '#6E655D',
                      fontSize: '13px',
                      textAlign: 'center',
                      marginTop: '36px',
                      padding: '0 16px',
                      lineHeight: 1.6
                    }}
                  >
                    {loadingProfile
                      ? 'Đang tải thông tin định danh tài khoản...'
                      : 'Tài khoản của bạn chưa có số điện thoại định danh trong cơ sở dữ liệu. Vui lòng cập nhật số điện thoại trong hồ sơ cá nhân để sử dụng Live Chat CSKH.'}
                  </div>
                ) : messages.length === 0 ? (
                  <div
                    style={{
                      color: '#6E655D',
                      fontSize: '13px',
                      textAlign: 'center',
                      marginTop: '36px',
                      padding: '0 16px',
                      lineHeight: 1.6
                    }}
                  >
                    Xin chào <strong>{customerName}</strong>! Hãy gửi lời nhắn hoặc đính kèm hình ảnh, video thực tế của sản phẩm để kết nối trực tiếp với chuyên viên CSKH.
                  </div>
                ) : (
                  messages.map((m, idx) => {
                    const isCustomer = !m.is_staff && m.sender !== 'CSKH' && m.sender !== 'STAFF';
                    const msgText = m.message || m.content;
                    const rawMediaUrl = m.video_url || m.image_url;
                    const fullMediaUrl = resolveMediaUrl(rawMediaUrl);
                    const msgIsVideo = Boolean(m.video_url) || isVideoAsset(rawMediaUrl);

                    return (
                      <div
                        key={m.id || idx}
                        className={`fc-cskh-bubble ${isCustomer ? 'customer' : 'staff'}`}
                      >
                        <div
                          style={{
                            fontSize: '10.5px',
                            marginBottom: '5px',
                            fontWeight: 600,
                            letterSpacing: '0.02em',
                            color: isCustomer ? '#D8CFC4' : '#8C6D53',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px'
                          }}
                        >
                          {isCustomer ? (
                            <>Bạn · {m.created_at}</>
                          ) : (
                            <>Chuyên viên CSKH · {m.created_at}</>
                          )}
                        </div>

                        {fullMediaUrl && (
                          <div
                            onClick={() => setLightboxMedia({ url: fullMediaUrl, isVideo: msgIsVideo })}
                            title={msgIsVideo ? 'Bấm để xem video toàn màn hình' : 'Bấm để phóng to ảnh'}
                            style={{
                              position: 'relative',
                              marginBottom: msgText ? '7px' : '0',
                              borderRadius: '9px',
                              overflow: 'hidden',
                              cursor: 'zoom-in',
                              border: isCustomer
                                ? '1px solid rgba(250, 248, 245, 0.18)'
                                : '1px solid #EAE4DC',
                              backgroundColor: '#1E1A17'
                            }}
                          >
                            {msgIsVideo ? (
                              <video
                                src={fullMediaUrl}
                                controls
                                preload="metadata"
                                onClick={(e) => e.stopPropagation()}
                                style={{
                                  display: 'block',
                                  maxWidth: '100%',
                                  maxHeight: '190px'
                                }}
                              />
                            ) : (
                              <img
                                src={fullMediaUrl}
                                alt="Ảnh đính kèm"
                                style={{
                                  display: 'block',
                                  maxWidth: '100%',
                                  maxHeight: '185px',
                                  objectFit: 'cover'
                                }}
                              />
                            )}
                            <div
                              style={{
                                position: 'absolute',
                                right: '7px',
                                top: '7px',
                                backgroundColor: 'rgba(44, 38, 33, 0.72)',
                                borderRadius: '6px',
                                padding: '3px 5px',
                                display: 'flex',
                                alignItems: 'center'
                              }}
                            >
                              <ZoomIn size={12} color="#FAF8F5" strokeWidth={1.7} />
                            </div>
                          </div>
                        )}

                        {msgText && (
                          <div
                            style={{
                              fontSize: '13px',
                              lineHeight: 1.5,
                              wordBreak: 'break-word',
                              whiteSpace: 'pre-wrap'
                            }}
                          >
                            {msgText}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Thanh xem trước Ảnh / Video đã chọn */}
              {previewUrl && (
                <div className="fc-cskh-preview-bar">
                  <div style={{ position: 'relative', display: 'inline-block', flexShrink: 0 }}>
                    {selectedIsVideo ? (
                      <video
                        src={previewUrl}
                        muted
                        style={{
                          width: '54px',
                          height: '54px',
                          objectFit: 'cover',
                          borderRadius: '8px',
                          border: '1px solid #8C6D53',
                          backgroundColor: '#2C2621',
                          display: 'block'
                        }}
                      />
                    ) : (
                      <img
                        src={previewUrl}
                        alt="Xem trước"
                        style={{
                          width: '54px',
                          height: '54px',
                          objectFit: 'cover',
                          borderRadius: '8px',
                          border: '1px solid #8C6D53',
                          display: 'block'
                        }}
                      />
                    )}
                    <button
                      type="button"
                      onClick={clearSelectedMedia}
                      title="Gỡ tệp đính kèm"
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
                      {selectedIsVideo ? 'Video sẵn sàng gửi CSKH' : 'Hình ảnh sẵn sàng gửi CSKH'}
                    </div>
                    <div
                      style={{
                        color: '#6E655D',
                        fontSize: '11.5px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        marginTop: '2px'
                      }}
                    >
                      {selectedFile?.name}
                    </div>
                  </div>
                </div>
              )}

              {/* Form nhập & đính kèm ảnh/video */}
              <form onSubmit={handleSend} className="fc-cskh-form">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
                  onChange={(e) => handleSelectMedia(e.target.files?.[0])}
                  style={{ display: 'none' }}
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={sending || !hasLockedPhone}
                  title="Đính kèm hình ảnh hoặc video sản phẩm"
                  className="fc-cskh-media-btn"
                  aria-label="Đính kèm hình ảnh hoặc video"
                >
                  <ImagePlus size={16} strokeWidth={1.6} />
                </button>

                <input
                  type="text"
                  disabled={!hasLockedPhone}
                  placeholder={
                    hasLockedPhone
                      ? 'Nhập câu hỏi hoặc dán ảnh (Ctrl+V)...'
                      : 'Tài khoản chưa có SĐT liên hệ...'
                  }
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onPaste={handlePasteMedia}
                  className="fc-cskh-input"
                />

                <button
                  type="submit"
                  disabled={sending || !hasLockedPhone || (!inputText.trim() && !selectedFile)}
                  className="fc-cskh-send"
                  aria-label="Gửi tin nhắn"
                >
                  <Send size={15} strokeWidth={1.7} />
                </button>
              </form>
            </>
          ) : (
            <div
              style={{
                flex: 1,
                padding: '22px 20px',
                overflowY: 'auto',
                backgroundColor: '#FAF8F5',
                color: '#2C2621',
                fontSize: '13.5px',
                lineHeight: 1.65
              }}
            >
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #EAE4DC',
                  borderRadius: '14px',
                  padding: '18px'
                }}
              >
                <div className="fc-cskh-kicker" style={{ marginBottom: '4px' }}>
                  Cam kết chất lượng
                </div>
                <h4
                  style={{
                    fontFamily: "'Be Vietnam Pro', 'Segoe UI', sans-serif",
                    fontSize: '20px',
                    fontWeight: 600,
                    color: '#2C2621',
                    margin: '0 0 12px'
                  }}
                >
                  Chính Sách Bảo Hành & Đổi Trả 12 Tháng
                </h4>
                <ul
                  style={{
                    paddingLeft: '18px',
                    margin: 0,
                    color: '#6E655D',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px'
                  }}
                >
                  <li>
                    <strong style={{ color: '#2C2621' }}>Đổi trả miễn phí trong 7 ngày:</strong> Áp dụng với sản phẩm lỗi kỹ thuật từ nhà sản xuất, trầy xước do vận chuyển hoặc giao sai mẫu.
                  </li>
                  <li>
                    <strong style={{ color: '#2C2621' }}>Bảo hành kết cấu 12 tháng:</strong> Bảo hành khung gỗ, đệm mút, hệ thống đèn và phụ kiện lắp ráp tại nhà.
                  </li>
                  <li>
                    <strong style={{ color: '#2C2621' }}>Quy trình hỗ trợ:</strong> Quý khách chỉ cần nhắn <strong style={{ color: '#2C2621' }}>Mã đơn hàng</strong> kèm <strong style={{ color: '#2C2621' }}>hình ảnh hoặc video thực tế</strong> qua tab <em>Live Chat CSKH</em>, chuyên viên sẽ tiếp nhận và điều phối xe thu hồi/đổi mới trong 24 giờ.
                  </li>
                </ul>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Lightbox phóng to Ảnh / Video */}
      {lightboxMedia.url && (
        <div
          onClick={() => setLightboxMedia({ url: '', isVideo: false })}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(44, 38, 33, 0.88)',
            backdropFilter: 'blur(4px)',
            zIndex: 2000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px'
          }}
        >
          <button
            type="button"
            onClick={() => setLightboxMedia({ url: '', isVideo: false })}
            aria-label="Đóng chế độ xem lớn"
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

          {lightboxMedia.isVideo ? (
            <video
              src={lightboxMedia.url}
              controls
              autoPlay
              onClick={(e) => e.stopPropagation()}
              style={{
                maxWidth: '92vw',
                maxHeight: '88vh',
                borderRadius: '12px',
                boxShadow: '0 18px 48px rgba(0, 0, 0, 0.45)',
                backgroundColor: '#000'
              }}
            />
          ) : (
            <img
              src={lightboxMedia.url}
              alt="Phóng to tệp đính kèm CSKH"
              onClick={(e) => e.stopPropagation()}
              style={{
                maxWidth: '92vw',
                maxHeight: '88vh',
                objectFit: 'contain',
                borderRadius: '12px',
                boxShadow: '0 18px 48px rgba(0, 0, 0, 0.45)'
              }}
            />
          )}
        </div>
      )}
    </>
  );
}