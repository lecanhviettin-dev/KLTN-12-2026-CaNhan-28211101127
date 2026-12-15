import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { useCart } from '../context/CartContext';
import { Search } from 'lucide-react';

const CATEGORIES = [
  { id: 'ALL', name: 'Tất cả sản phẩm' },
  { id: 'SOFA', name: 'Sofa và ghế thư giãn' },
  { id: 'BAN', name: 'Bàn trà và bàn ăn' },
  { id: 'GHE', name: 'Ghế đơn và ghế ăn' },
  { id: 'TU', name: 'Tủ và kệ trang trí' },
  { id: 'DEN', name: 'Đèn treo và chiếu sáng' }
];

const STYLES = [
  { id: 'ALL', name: 'Tất cả phong cách' },
  { id: 'JAPANDI', name: 'Japandi (Nhật - Bắc Âu)' },
  { id: 'MODERN', name: 'Modern (Hiện đại)' },
  { id: 'SCANDINAVIAN', name: 'Scandinavian (Bắc Âu)' },
  { id: 'MINIMALIST', name: 'Minimalist (Tối giản)' },
  { id: 'INDUSTRIAL', name: 'Industrial (Công nghiệp)' },
  { id: 'INDOCHINE', name: 'Indochine (Đông Dương)' },
  { id: 'LUXURY', name: 'Luxury (Sang trọng)' }
];

const CATEGORY_LABELS = {
  SOFA: 'Sofa & ghế thư giãn',
  BAN: 'Bàn trà & bàn ăn',
  GHE: 'Ghế đơn & ghế ăn',
  TU: 'Tủ & kệ trang trí',
  DEN: 'Đèn & chiếu sáng'
};

const STYLE_THEMES = {
  JAPANDI: {
    label: 'Japandi',
    cardBg: '#FCF9F0',
    cardBorder: '#E6D7AC',
    badgeBg: '#F6EED3',
    badgeText: '#7C6226',
    btnBg: '#8C6E32',
    btnHover: '#735824',
    priceColor: '#7C6226'
  },
  MODERN: {
    label: 'Modern',
    cardBg: '#F3F7FB',
    cardBorder: '#C7D8E8',
    badgeBg: '#E3EEF7',
    badgeText: '#355C7D',
    btnBg: '#3B658A',
    btnHover: '#2E506E',
    priceColor: '#355C7D'
  },
  SCANDINAVIAN: {
    label: 'Scandinavian',
    cardBg: '#F4F8F8',
    cardBorder: '#C9D9DC',
    badgeBg: '#E4EFF1',
    badgeText: '#3E636B',
    btnBg: '#466E77',
    btnHover: '#375860',
    priceColor: '#3E636B'
  },
  MINIMALIST: {
    label: 'Minimalist',
    cardBg: '#F8F7F5',
    cardBorder: '#DDD8D0',
    badgeBg: '#ECEAE5',
    badgeText: '#544F49',
    btnBg: '#4F4A44',
    btnHover: '#3B3732',
    priceColor: '#4F4A44'
  },
  INDUSTRIAL: {
    label: 'Industrial',
    cardBg: '#F5F3F1',
    cardBorder: '#CFC7C0',
    badgeBg: '#E8E2DC',
    badgeText: '#574B43',
    btnBg: '#5E5047',
    btnHover: '#493E37',
    priceColor: '#574B43'
  },
  INDOCHINE: {
    label: 'Indochine',
    cardBg: '#F2F7F3',
    cardBorder: '#C3D6C7',
    badgeBg: '#E1EFE4',
    badgeText: '#3B5E44',
    btnBg: '#42694C',
    btnHover: '#34533C',
    priceColor: '#3B5E44'
  },
  LUXURY: {
    label: 'Luxury',
    cardBg: '#FAF4F6',
    cardBorder: '#E2CAD3',
    badgeBg: '#F3E4EA',
    badgeText: '#754558',
    btnBg: '#7D4B5F',
    btnHover: '#633A4B',
    priceColor: '#754558'
  },
  DEFAULT: {
    label: 'Tuyển chọn',
    cardBg: '#FFFFFF',
    cardBorder: '#EAE4DC',
    badgeBg: '#EFE8DE',
    badgeText: '#6E5641',
    btnBg: '#2C2621',
    btnHover: '#433A33',
    priceColor: '#735740'
  }
};

const getStyleTheme = (styleTag) => {
  const key = String(styleTag || '').toUpperCase().trim();
  return STYLE_THEMES[key] || STYLE_THEMES.DEFAULT;
};

const minDelay = (ms = 1000) => new Promise((resolve) => setTimeout(resolve, ms));

export default function ProductList() {
  const { addToCart } = useCart();
  const fileInputRef = useRef(null);

  const [products, setProducts] = useState([]);
  const [complementaryProducts, setComplementaryProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingLabel, setLoadingLabel] = useState('Đang chuẩn bị không gian trưng bày...');

  // State đề xuất cá nhân hóa
  const [recommendedProducts, setRecommendedProducts] = useState([]);
  const [userStyleProfile, setUserStyleProfile] = useState(null);

  // Bộ lọc thanh công cụ bên trái
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedStyle, setSelectedStyle] = useState('ALL');
  const [keyword, setKeyword] = useState('');
  const [maxPrice, setMaxPrice] = useState(30000000);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  // State tìm kiếm bằng hình ảnh AI
  const [previewImage, setPreviewImage] = useState(null);
  const [searchingAI, setSearchingAI] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState(null);

  // Thông báo Toast tinh tế
  const [toastMessage, setToastMessage] = useState(null);
  const toastTimerRef = useRef(null);

  const showToast = (msg) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const getUserIdentity = () => {
    const userStr = localStorage.getItem('user_info');
    if (userStr) {
      try {
        const u = JSON.parse(userStr);
        return {
          user_id: u.id || '',
          identifier: u.phone || u.phone_number || u.email || u.full_name || 'guest_user',
          full_name: u.full_name || '',
          phone: u.phone || u.phone_number || '',
          email: u.email || ''
        };
      } catch (e) {}
    }
    return { user_id: '', identifier: 'guest_user', full_name: '', phone: '', email: '' };
  };

  const trackBehavior = async (payload) => {
    try {
      const identity = getUserIdentity();
      await axiosClient.post('/recommendations/track', {
        user_identifier: identity.identifier,
        ...payload
      });
    } catch (e) {}
  };

  const fetchPersonalizedRecommendations = async () => {
    try {
      const identity = getUserIdentity();
      const params = new URLSearchParams({
        user_id: identity.user_id,
        user_identifier: identity.identifier,
        customer_name: identity.full_name,
        phone_number: identity.phone,
        email: identity.email,
        limit: '4'
      });
      const res = await axiosClient.get(`/recommendations/for-you?${params.toString()}`);
      if (res.data?.success) {
        setRecommendedProducts(res.data.data || []);
        setUserStyleProfile(res.data.profile || null);
      }
    } catch (err) {
      console.error('Lỗi tải đề xuất cá nhân hóa:', err);
    }
  };

  const getImageUrl = (url) => {
    if (!url) return 'https://via.placeholder.com/400x300/F3EFEA/8C6D53?text=Furniture';
    if (url.startsWith('http')) return url;
    return `http://localhost:8005${url}`;
  };

  const fetchProducts = async (customLabel = 'Đang tải bộ sưu tập nội thất...') => {
    setLoadingLabel(customLabel);
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedCategory !== 'ALL') params.append('category', selectedCategory);
      if (selectedStyle !== 'ALL') params.append('style_tag', selectedStyle);
      if (keyword.trim()) params.append('keyword', keyword.trim());
      if (maxPrice < 30000000) params.append('max_price', String(maxPrice));

      const [res] = await Promise.all([
        axiosClient.get(`/products?${params.toString()}`),
        minDelay(1000)
      ]);

      if (res.data?.success) {
        setProducts(res.data.data);
        setComplementaryProducts([]);
      }
    } catch (err) {
      console.error('Lỗi tải sản phẩm:', err);
      showToast(
        'Không thể tải danh sách sản phẩm: ' +
          (err.response?.data?.detail || err.message || 'Vui lòng thử lại.')
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPersonalizedRecommendations();
  }, []);

  useEffect(() => {
    if (!aiAnalysis) {
      fetchProducts('Đang lọc thiết kế phù hợp...');
    }
  }, [selectedCategory, selectedStyle, maxPrice]);

  const handleKeywordSearch = async (e) => {
    e.preventDefault();
    setAiAnalysis(null);
    setPreviewImage(null);
    setMobileFilterOpen(false);
    if (keyword.trim()) {
      await trackBehavior({ action_type: 'SEARCH', keyword: keyword.trim() });
      fetchPersonalizedRecommendations();
    }
    fetchProducts('Đang tìm kiếm sản phẩm...');
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const objectUrl = URL.createObjectURL(file);
    setPreviewImage(objectUrl);
    setSearchingAI(true);
    setLoadingLabel('Trợ lý AI đang phân tích đường nét và phong cách ảnh...');
    setLoading(true);

    const formData = new FormData();
    formData.append('file', file);

    try {
      const [res] = await Promise.all([
        axiosClient.post('/products/search-by-image', formData, {
          headers: { 'Content-Type': 'multipart/form-data' }
        }),
        minDelay(1100)
      ]);

      if (res.data?.success) {
        const analysis = res.data.analysis;
        setAiAnalysis(analysis);
        setProducts(res.data.data || []);
        setComplementaryProducts(res.data.complementary || []);

        if (analysis?.category) setSelectedCategory(analysis.category);
        if (analysis?.style_tag) setSelectedStyle(analysis.style_tag);

        await trackBehavior({
          action_type: 'AI_IMAGE_SEARCH',
          category: analysis?.category,
          style_tag: analysis?.style_tag
        });
        fetchPersonalizedRecommendations();
      }
    } catch (err) {
      showToast('Không thể phân tích hình ảnh: ' + (err.response?.data?.detail || err.message));
    } finally {
      setSearchingAI(false);
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleResetFilters = () => {
    setAiAnalysis(null);
    setPreviewImage(null);
    setComplementaryProducts([]);
    setSelectedCategory('ALL');
    setSelectedStyle('ALL');
    setKeyword('');
    setMaxPrice(30000000);
    setMobileFilterOpen(false);
  };

  const handleProductClick = (product) => {
    trackBehavior({
      action_type: 'VIEW_PRODUCT',
      product_id: product.id,
      category: product.category,
      style_tag: product.style_tag
    });
  };

  const handleAddToCartWithTracking = async (product) => {
    const ok = await addToCart(product);
    if (ok !== false) {
      trackBehavior({
        action_type: 'ADD_TO_CART',
        product_id: product.id,
        category: product.category,
        style_tag: product.style_tag
      });
      fetchPersonalizedRecommendations();
      showToast(`Đã thêm "${product.name}" vào giỏ hàng`);
    }
  };

  const hasActiveFilters =
    Boolean(aiAnalysis) ||
    selectedCategory !== 'ALL' ||
    selectedStyle !== 'ALL' ||
    Boolean(keyword) ||
    maxPrice < 30000000;

  return (
    <div className="fc-shell">
      <style>{`
        .fc-shell {
          min-height: 100vh;
          background-color: #FAF8F5;
          color: #2C2621;
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          position: relative;
          display: flex;
          flex-direction: column;
        }

        /* Thủy ấn kiến trúc nội thất ẩn chìm ở nền sau */
        .fc-watermark-bg {
          position: fixed;
          inset: 0;
          pointer-events: none;
          z-index: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
        }

        @keyframes fcFadeSlideUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes fcOrbitCW {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        @keyframes fcOrbitCCW {
          from { transform: rotate(360deg); }
          to { transform: rotate(0deg); }
        }

        @keyframes fcPulseBreath {
          0%, 100% { opacity: 0.72; transform: scale(0.97); }
          50% { opacity: 1; transform: scale(1.03); }
        }

        @keyframes fcToastIn {
          from { opacity: 0; transform: translateY(14px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        .fc-animate-in {
          animation: fcFadeSlideUp 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        /* Vòng xoay chờ giữa màn hình */
        .fc-loader-overlay {
          position: fixed;
          inset: 0;
          background-color: rgba(250, 248, 245, 0.82);
          backdrop-filter: blur(5px);
          z-index: 9990;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 18px;
          transition: opacity 0.3s ease;
        }

        .fc-loader-orbital {
          position: relative;
          width: 76px;
          height: 76px;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .fc-ring-outer {
          position: absolute;
          inset: 0;
          border-radius: 50%;
          border: 1.5px solid #E4DDD2;
          border-top-color: #8C6D53;
          border-right-color: #2C2621;
          animation: fcOrbitCW 1.35s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite;
        }

        .fc-ring-inner {
          position: absolute;
          inset: 11px;
          border-radius: 50%;
          border: 1.5px dashed #C7B9A7;
          border-bottom-color: #8C6D53;
          animation: fcOrbitCCW 1.8s linear infinite;
        }

        .fc-loader-core {
          animation: fcPulseBreath 1.6s ease-in-out infinite;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        /* Bố cục 2 vùng: Thanh công cụ mép trái + Vùng nội dung chính */
        .fc-workspace-layout {
          position: relative;
          z-index: 1;
          display: flex;
          align-items: stretch;
          flex: 1;
          width: 100%;
        }

        /* Thanh công cụ tìm kiếm nằm sát mép trái (ngoài container chính) */
        .fc-left-rail {
          width: 276px;
          flex-shrink: 0;
          background-color: rgba(245, 241, 235, 0.92);
          backdrop-filter: blur(6px);
          border-right: 1px solid #E5DDD2;
          padding: 28px 20px 36px;
          position: sticky;
          top: 0;
          max-height: 100vh;
          overflow-y: auto;
          box-sizing: border-box;
        }

        .fc-mobile-filter-bar {
          display: none;
          padding: 14px 20px 0;
          position: relative;
          z-index: 2;
        }

        @media (max-width: 960px) {
          .fc-workspace-layout {
            flex-direction: column;
          }
          .fc-mobile-filter-bar {
            display: flex;
            justify-content: space-between;
            align-items: center;
          }
          .fc-left-rail {
            width: 100%;
            position: static;
            max-height: none;
            border-right: none;
            border-bottom: 1px solid #E5DDD2;
            display: none;
          }
          .fc-left-rail.open {
            display: block;
          }
        }

        /* Container chính bên phải */
        .fc-main-area {
          flex: 1;
          min-width: 0;
          padding: 28px 32px 64px;
        }

        .fc-main-container {
          max-width: 1160px;
          margin: 0 auto;
        }

        /* Form controls */
        .fc-rail-heading {
          font-size: 13px;
          font-weight: 600;
          color: #2C2621;
          margin: 0 0 10px;
        }

        .fc-input {
          width: 100%;
          padding: 9px 12px;
          border-radius: 9px;
          background-color: #FFFFFF;
          color: #2C2621;
          border: 1px solid #DFD7CC;
          font-size: 13px;
          outline: none;
          box-sizing: border-box;
          transition: border-color 0.2s ease, box-shadow 0.2s ease;
        }

        .fc-input:focus {
          border-color: #8C6D53;
          box-shadow: 0 0 0 3px rgba(140, 109, 83, 0.12);
        }

        .fc-cat-btn {
          width: 100%;
          text-align: left;
          padding: 8px 11px;
          border-radius: 8px;
          border: 1px solid transparent;
          background-color: transparent;
          color: #5C534B;
          font-size: 13px;
          cursor: pointer;
          display: flex;
          justify-content: space-between;
          align-items: center;
          transition: all 0.2s ease;
        }

        .fc-cat-btn:hover {
          background-color: #ECE5DB;
          color: #2C2621;
        }

        .fc-cat-btn.active {
          background-color: #FFFFFF;
          border-color: #DCD2C4;
          color: #2C2621;
          font-weight: 600;
          box-shadow: 0 2px 6px rgba(44, 38, 33, 0.04);
        }

        .fc-range {
          width: 100%;
          accent-color: #8C6D53;
          cursor: pointer;
        }

        /* Hero Banner */
        .fc-hero-banner {
          background: linear-gradient(135deg, rgba(245, 241, 235, 0.94) 0%, rgba(237, 230, 220, 0.94) 100%);
          border: 1px solid #E4DDD2;
          border-radius: 18px;
          padding: 26px 30px;
          margin-bottom: 26px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 18px;
        }

        .fc-hero-kicker {
          font-size: 12.5px;
          font-weight: 500;
          color: #8C6D53;
          margin-bottom: 4px;
        }

        .fc-hero-title {
          font-family: 'Be Vietnam Pro', 'Segoe UI', sans-serif;
          font-size: 29px;
          font-weight: 600;
          color: #2C2621;
          margin: 0;
          line-height: 1.25;
        }

        .fc-hero-sub {
          color: #6E655D;
          font-size: 13.5px;
          margin: 6px 0 0;
          max-width: 560px;
          line-height: 1.55;
        }

        /* Buttons */
        .fc-btn-primary {
          background-color: #2C2621;
          color: #FAF8F5;
          border: none;
          padding: 10px 18px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          text-decoration: none;
          transition: background-color 0.25s ease, transform 0.18s ease, box-shadow 0.25s ease;
        }

        .fc-btn-primary:hover:not(:disabled) {
          background-color: #433A33;
          box-shadow: 0 6px 16px rgba(44, 38, 33, 0.12);
        }

        .fc-btn-primary:active:not(:disabled) {
          transform: scale(0.985);
        }

        .fc-btn-primary:disabled {
          opacity: 0.65;
          cursor: wait;
        }

        .fc-btn-secondary {
          background-color: rgba(255, 255, 255, 0.88);
          color: #2C2621;
          border: 1px solid #DFD7CC;
          padding: 9px 14px;
          border-radius: 10px;
          font-size: 12.5px;
          font-weight: 500;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          text-decoration: none;
          transition: background-color 0.22s ease, border-color 0.22s ease, transform 0.18s ease;
        }

        .fc-btn-secondary:hover {
          background-color: #FFFFFF;
          border-color: #C4B7A6;
        }

        .fc-btn-secondary:active {
          transform: scale(0.985);
        }

        .fc-style-cta {
          color: #FFFFFF;
          border: none;
          border-radius: 9px;
          font-weight: 500;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          text-decoration: none;
          transition: filter 0.22s ease, transform 0.18s ease, box-shadow 0.22s ease;
        }

        .fc-style-cta:hover {
          filter: brightness(0.92);
          box-shadow: 0 5px 14px rgba(44, 38, 33, 0.14);
        }

        .fc-style-cta:active {
          transform: scale(0.985);
        }

        /* AI Panel */
        .fc-ai-panel {
          background-color: #FFFFFF;
          border: 1px solid #E2D9CE;
          border-left: 3px solid #8C6D53;
          border-radius: 16px;
          padding: 20px 24px;
          margin-bottom: 26px;
          display: grid;
          grid-template-columns: 108px 1fr;
          gap: 20px;
          align-items: center;
          box-shadow: 0 8px 24px rgba(44, 38, 33, 0.035);
        }

        @media (max-width: 680px) {
          .fc-ai-panel {
            grid-template-columns: 1fr;
          }
          .fc-main-area {
            padding: 20px 18px 48px;
          }
        }

        /* Personalized Section */
        .fc-rec-section {
          background-color: rgba(244, 239, 232, 0.85);
          border: 1px solid #E7DFD4;
          border-radius: 18px;
          padding: 22px 24px;
          margin-bottom: 30px;
        }

        /* Product Cards */
        .fc-card {
          border-radius: 16px;
          border-width: 1px;
          border-style: solid;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1),
                      box-shadow 0.35s cubic-bezier(0.22, 1, 0.36, 1);
        }

        .fc-card:hover {
          transform: translateY(-4px);
          box-shadow: 0 14px 28px rgba(44, 38, 33, 0.075);
        }

        .fc-card-img-wrap {
          position: relative;
          height: 205px;
          background-color: #EFEAE2;
          overflow: hidden;
        }

        .fc-card-img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          transition: transform 0.65s cubic-bezier(0.22, 1, 0.36, 1);
        }

        .fc-card:hover .fc-card-img {
          transform: scale(1.04);
        }

        /* Footer thông tin cửa hàng */
        .fc-footer {
          position: relative;
          z-index: 1;
          background-color: #F2ECE3;
          border-top: 1px solid #E2D9CC;
          padding: 40px 32px 32px;
          color: #5C534B;
        }

        .fc-footer-inner {
          max-width: 1280px;
          margin: 0 auto;
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
          gap: 28px;
        }

        .fc-footer-title {
          font-size: 13.5px;
          font-weight: 600;
          color: #2C2621;
          margin: 0 0 10px;
        }

        .fc-footer-text {
          font-size: 13px;
          line-height: 1.65;
          margin: 0 0 6px;
          color: #6E655D;
        }

        /* Toast */
        .fc-toast {
          position: fixed;
          bottom: 24px;
          right: 24px;
          background-color: #2C2621;
          color: #FAF8F5;
          padding: 12px 18px;
          border-radius: 12px;
          font-size: 13px;
          box-shadow: 0 12px 28px rgba(44, 38, 33, 0.18);
          border: 1px solid #4A4038;
          z-index: 9999;
          animation: fcToastIn 0.3s cubic-bezier(0.22, 1, 0.36, 1);
        }
      `}</style>

      {/* HÌNH LOGO NỘI THẤT ẨN CHÌM Ở PHÍA SAU */}
      <div className="fc-watermark-bg" aria-hidden="true">
        <svg
          width="680"
          height="680"
          viewBox="0 0 400 400"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ opacity: 0.038 }}
        >
          {/* Vòm kiến trúc */}
          <path
            d="M85 335V165C85 101.487 136.487 50 200 50C263.513 50 315 101.487 315 165V335"
            stroke="#2C2621"
            strokeWidth="3"
          />
          <path
            d="M110 335V170C110 120.294 150.294 80 200 80C249.706 80 290 120.294 290 170V335"
            stroke="#8C6D53"
            strokeWidth="1.8"
          />
          {/* Đèn thả tối giản */}
          <line x1="200" y1="80" x2="200" y2="142" stroke="#2C2621" strokeWidth="2.2" />
          <path
            d="M168 164C168 148 182 140 200 140C218 140 232 148 232 164H168Z"
            stroke="#2C2621"
            strokeWidth="2.5"
          />
          {/* Ghế thư giãn dáng cong Bắc Âu */}
          <path
            d="M135 232C135 212 155 202 200 202C245 202 265 212 265 232V268H135V232Z"
            stroke="#2C2621"
            strokeWidth="2.6"
          />
          <rect x="124" y="268" width="152" height="22" rx="11" stroke="#8C6D53" strokeWidth="2.4" />
          <line x1="148" y1="290" x2="138" y2="335" stroke="#2C2621" strokeWidth="2.6" />
          <line x1="252" y1="290" x2="262" y2="335" stroke="#2C2621" strokeWidth="2.6" />
          <line x1="65" y1="335" x2="335" y2="335" stroke="#2C2621" strokeWidth="2.4" />
        </svg>
      </div>

      {/* HIỆU ỨNG XOAY CHỜ LOAD GIỮA MÀN HÌNH (TỐI THIỂU 1 GIÂY) */}
      {loading && (
        <div className="fc-loader-overlay" role="status" aria-live="polite">
          <div className="fc-loader-orbital">
            <div className="fc-ring-outer" />
            <div className="fc-ring-inner" />
            <div className="fc-loader-core">
              <svg width="26" height="26" viewBox="0 0 36 36" fill="none">
                <path
                  d="M9 28V16C9 11.0294 13.0294 7 18 7C22.9706 7 27 11.0294 27 16V28"
                  stroke="#2C2621"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <path
                  d="M12 22H24M14 22V28M22 22V28"
                  stroke="#8C6D53"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          </div>
          <div style={{ fontSize: '13.5px', color: '#4E463F', fontWeight: 500 }}>
            {loadingLabel}
          </div>
        </div>
      )}

      {/* THANH MỞ BỘ LỌC TRÊN MÀN HÌNH NHỎ */}
      <div className="fc-mobile-filter-bar">
        <span style={{ fontSize: '13px', color: '#6E655D' }}>
          Công cụ tìm kiếm &amp; phân loại
        </span>
        <button
          type="button"
          onClick={() => setMobileFilterOpen((prev) => !prev)}
          className="fc-btn-secondary"
        >
          {mobileFilterOpen ? 'Đóng bộ lọc' : 'Mở bộ lọc'}
        </button>
      </div>

      {/* BỐ CỤC CHÍNH: THANH CÔNG CỤ BÊN TRÁI + CONTAINER SẢN PHẨM */}
      <div className="fc-workspace-layout">
        {/* THANH CÔNG CỤ TÌM KIẾM & BỘ LỌC NẰM BÊN TRÁI (NGOÀI CONTAINER CHÍNH) */}
        <aside className={`fc-left-rail ${mobileFilterOpen ? 'open' : ''}`}>
          <div style={{ marginBottom: '20px', paddingBottom: '14px', borderBottom: '1px solid #E5DDD2' }}>
            <div style={{ fontSize: '14px', fontWeight: 600, color: '#2C2621' }}>
              Tìm kiếm &amp; bộ lọc
            </div>
            <div style={{ fontSize: '12px', color: '#8C6D53', marginTop: '3px' }}>
              Tinh chỉnh không gian theo nhu cầu
            </div>
          </div>

          {/* Tìm theo từ khóa */}
          <form onSubmit={handleKeywordSearch} style={{ marginBottom: '22px' }}>
            <label className="fc-rail-heading" style={{ display: 'block' }}>
              Từ khóa sản phẩm
            </label>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                type="text"
                placeholder="Tên bàn, ghế, đèn..."
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                className="fc-input"
              />
              <button
                type="submit"
                className="fc-btn-primary"
                style={{ padding: '0 12px', borderRadius: '9px' }}
                aria-label="Tìm kiếm"
              >
                <Search size={14} strokeWidth={1.7} />
              </button>
            </div>
          </form>

          {/* Danh mục sản phẩm */}
          <div style={{ marginBottom: '22px' }}>
            <div className="fc-rail-heading">Danh mục nội thất</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {CATEGORIES.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setAiAnalysis(null);
                      setSelectedCategory(cat.id);
                      setMobileFilterOpen(false);
                      if (cat.id !== 'ALL') {
                        trackBehavior({ action_type: 'SEARCH', category: cat.id });
                      }
                    }}
                    className={`fc-cat-btn ${active ? 'active' : ''}`}
                  >
                    <span>{cat.name}</span>
                    {active && (
                      <span
                        style={{
                          width: '6px',
                          height: '6px',
                          borderRadius: '50%',
                          backgroundColor: '#8C6D53'
                        }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Phong cách thiết kế */}
          <div style={{ marginBottom: '22px' }}>
            <label className="fc-rail-heading" style={{ display: 'block' }}>
              Phong cách thiết kế
            </label>
            <select
              value={selectedStyle}
              onChange={(e) => {
                setAiAnalysis(null);
                setSelectedStyle(e.target.value);
                setMobileFilterOpen(false);
                if (e.target.value !== 'ALL') {
                  trackBehavior({ action_type: 'SEARCH', style_tag: e.target.value });
                }
              }}
              className="fc-input"
            >
              {STYLES.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
          </div>

          {/* Ngân sách tối đa */}
          <div style={{ marginBottom: '22px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '8px' }}>
              <span className="fc-rail-heading" style={{ marginBottom: 0 }}>
                Ngân sách tối đa
              </span>
              <span style={{ color: '#735740', fontWeight: 600, fontSize: '12.5px' }}>
                {maxPrice.toLocaleString('vi-VN')} VNĐ
              </span>
            </div>
            <input
              type="range"
              min="500000"
              max="30000000"
              step="500000"
              value={maxPrice}
              onChange={(e) => {
                setAiAnalysis(null);
                setMaxPrice(Number(e.target.value));
              }}
              className="fc-range"
            />
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="fc-btn-secondary"
              style={{ width: '100%' }}
            >
              Đặt lại toàn bộ bộ lọc
            </button>
          )}
        </aside>

        {/* VÙNG NỘI DUNG CHÍNH */}
        <main className="fc-main-area">
          <div className="fc-main-container">
            {/* Banner tìm kiếm bằng hình ảnh AI */}
            <section className="fc-hero-banner fc-animate-in">
              <div>
                <div className="fc-hero-kicker">Furniture AI Store · Tư vấn không gian sống</div>
                <h1 className="fc-hero-title">Bộ sưu tập nội thất tuyển chọn</h1>
                <p className="fc-hero-sub">
                  Tải lên hình ảnh căn phòng hoặc mẫu nội thất yêu thích để trợ lý AI nhận diện phong cách và gợi ý các thiết kế đồng điệu.
                </p>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                {previewImage && (
                  <img
                    src={previewImage}
                    alt="Ảnh mẫu đã tải lên"
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '10px',
                      objectFit: 'cover',
                      border: '1px solid #C9BEB0'
                    }}
                  />
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleImageUpload}
                  style={{ display: 'none' }}
                />

                <button
                  type="button"
                  disabled={searchingAI}
                  onClick={() => fileInputRef.current?.click()}
                  className="fc-btn-primary"
                >
                  {searchingAI ? 'Đang phân tích hình ảnh...' : 'Tìm kiếm qua ảnh mẫu'}
                </button>
              </div>
            </section>

            {/* Khối kết quả phân tích thị giác AI */}
            {aiAnalysis && (
              <section className="fc-ai-panel fc-animate-in">
                <div style={{ position: 'relative' }}>
                  <img
                    src={previewImage}
                    alt="Ảnh phân tích AI"
                    style={{
                      width: '108px',
                      height: '108px',
                      borderRadius: '12px',
                      objectFit: 'cover',
                      border: '1px solid #DFD7CC'
                    }}
                  />
                  <span
                    style={{
                      position: 'absolute',
                      bottom: '-8px',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      backgroundColor: '#EEF2EC',
                      color: '#4A6344',
                      border: '1px solid #D5E0D2',
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '2px 9px',
                      borderRadius: '999px',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    Độ tin cậy {aiAnalysis.confidence}%
                  </span>
                </div>

                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px', flexWrap: 'wrap' }}>
                    <span style={{ color: '#2C2621', fontWeight: 600, fontSize: '15px' }}>
                      Kết quả phân tích thẩm mỹ từ hình ảnh
                    </span>

                    <span
                      style={{
                        backgroundColor: '#F3EFEA',
                        color: '#5C4D3C',
                        border: '1px solid #E2D9CE',
                        padding: '3px 10px',
                        borderRadius: '999px',
                        fontSize: '12px',
                        fontWeight: 500
                      }}
                    >
                      Chủng loại: {aiAnalysis.category_name}
                    </span>

                    <span
                      style={{
                        backgroundColor: getStyleTheme(aiAnalysis.style_tag).badgeBg,
                        color: getStyleTheme(aiAnalysis.style_tag).badgeText,
                        border: `1px solid ${getStyleTheme(aiAnalysis.style_tag).cardBorder}`,
                        padding: '3px 10px',
                        borderRadius: '999px',
                        fontSize: '12px',
                        fontWeight: 500
                      }}
                    >
                      Phong cách: {aiAnalysis.style_name}
                    </span>
                  </div>

                  <p style={{ color: '#4E463F', fontSize: '13.5px', margin: '6px 0 10px', lineHeight: 1.6 }}>
                    {aiAnalysis.reasoning}
                  </p>

                  <div style={{ display: 'flex', gap: '20px', fontSize: '12.5px', color: '#6E655D', flexWrap: 'wrap' }}>
                    <span>
                      <strong style={{ color: '#2C2621', fontWeight: 600 }}>Chất liệu gợi ý:</strong> {aiAnalysis.materials}
                    </span>
                    <span>
                      <strong style={{ color: '#2C2621', fontWeight: 600 }}>Bảng màu chủ đạo:</strong>{' '}
                      {Array.isArray(aiAnalysis.colors) ? aiAnalysis.colors.join(' · ') : aiAnalysis.colors}
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* Khu vực đề xuất cá nhân hóa */}
            {!aiAnalysis && recommendedProducts.length > 0 && (
              <section className="fc-rec-section fc-animate-in">
                <div style={{ marginBottom: '18px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 500, color: '#8C6D53', marginBottom: '3px' }}>
                    Gợi ý cá nhân hóa
                  </div>
                  <h2 style={{ color: '#2C2621', margin: 0, fontSize: '18px', fontWeight: 600 }}>
                    Dành riêng cho gu thẩm mỹ của bạn
                  </h2>
                  {userStyleProfile && (
                    <div style={{ color: '#6E655D', fontSize: '12.5px', marginTop: '4px' }}>
                      Phong cách ưu tiên: <strong style={{ color: '#2C2621' }}>{userStyleProfile.favorite_style}</strong> ·{' '}
                      Tổng hợp từ: {userStyleProfile.sources?.join(', ')}
                    </div>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(238px, 1fr))', gap: '18px' }}>
                  {recommendedProducts.map((rp) => {
                    const theme = getStyleTheme(rp.style_tag);
                    return (
                      <div
                        key={rp.id}
                        className="fc-card"
                        style={{
                          backgroundColor: theme.cardBg,
                          borderColor: theme.cardBorder
                        }}
                      >
                        <div>
                          <div className="fc-card-img-wrap" style={{ height: '165px' }}>
                            <img
                              src={getImageUrl(rp.image_url)}
                              alt={rp.name}
                              className="fc-card-img"
                            />
                            <span
                              style={{
                                position: 'absolute',
                                top: '10px',
                                left: '10px',
                                backgroundColor: theme.badgeBg,
                                color: theme.badgeText,
                                border: `1px solid ${theme.cardBorder}`,
                                fontSize: '11px',
                                fontWeight: 600,
                                padding: '3px 10px',
                                borderRadius: '999px'
                              }}
                            >
                              {rp.recommend_badge}
                            </span>
                          </div>

                          <div style={{ padding: '14px 16px 8px' }}>
                            <h3 style={{ color: '#2C2621', fontSize: '14.5px', fontWeight: 600, margin: '0 0 6px' }}>
                              {rp.name}
                            </h3>
                            <p style={{ color: '#6E655D', fontSize: '12px', margin: '0 0 10px', lineHeight: 1.45 }}>
                              {rp.recommend_reason}
                            </p>
                            <div style={{ color: theme.priceColor, fontWeight: 600, fontSize: '15px' }}>
                              {Number(rp.price).toLocaleString('vi-VN')} VNĐ
                            </div>
                          </div>
                        </div>

                        <div style={{ padding: '10px 16px 16px', display: 'flex', gap: '8px' }}>
                          <Link
                            to={`/products/${rp.id}`}
                            onClick={() => handleProductClick(rp)}
                            className="fc-style-cta"
                            style={{
                              flex: 1,
                              padding: '8px 12px',
                              fontSize: '12.5px',
                              backgroundColor: theme.btnBg
                            }}
                          >
                            Xem thiết kế
                          </Link>
                          <button
                            type="button"
                            onClick={() => handleAddToCartWithTracking(rp)}
                            className="fc-btn-secondary"
                            style={{ padding: '8px 11px', fontSize: '12px' }}
                          >
                            Thêm giỏ
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Danh sách sản phẩm chính */}
            <section>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '18px' }}>
                <h2 style={{ color: '#2C2621', margin: 0, fontSize: '18px', fontWeight: 600 }}>
                  {aiAnalysis
                    ? `Thiết kế ${aiAnalysis.category_name} tương đồng (${products.length})`
                    : `Danh sách sản phẩm (${products.length})`}
                </h2>
              </div>

              {!loading && products.length === 0 ? (
                <div
                  className="fc-animate-in"
                  style={{
                    backgroundColor: '#FFFFFF',
                    padding: '56px 24px',
                    borderRadius: '16px',
                    textAlign: 'center',
                    border: '1px solid #EAE4DC'
                  }}
                >
                  <p style={{ color: '#6E655D', fontSize: '14px', marginBottom: '16px' }}>
                    Chưa có thiết kế nào phù hợp với điều kiện lọc hiện tại.
                  </p>
                  <button type="button" onClick={handleResetFilters} className="fc-btn-primary">
                    Xem toàn bộ bộ sưu tập
                  </button>
                </div>
              ) : (
                <div
                  key={`${selectedCategory}-${selectedStyle}-${maxPrice}-${Boolean(aiAnalysis)}`}
                  className="fc-animate-in"
                  style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '22px' }}
                >
                  {products.map((p) => {
                    const isExactMatch = Boolean(p.is_same_category && p.is_same_style);
                    const theme = getStyleTheme(p.style_tag);
                    const catText = CATEGORY_LABELS[String(p.category || '').toUpperCase()] || p.category;

                    return (
                      <div
                        key={p.id}
                        className="fc-card"
                        style={{
                          backgroundColor: theme.cardBg,
                          borderColor: isExactMatch ? '#9BB295' : theme.cardBorder
                        }}
                      >
                        <div>
                          <div className="fc-card-img-wrap">
                            <img
                              src={getImageUrl(p.image_url)}
                              alt={p.name}
                              className="fc-card-img"
                            />

                            {p.style_tag && (
                              <span
                                style={{
                                  position: 'absolute',
                                  top: '12px',
                                  left: '12px',
                                  backgroundColor: theme.badgeBg,
                                  color: theme.badgeText,
                                  border: `1px solid ${theme.cardBorder}`,
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  padding: '3px 10px',
                                  borderRadius: '999px'
                                }}
                              >
                                {theme.label}
                              </span>
                            )}

                            {p.similarity && (
                              <span
                                style={{
                                  position: 'absolute',
                                  top: '12px',
                                  right: '12px',
                                  backgroundColor: 'rgba(255, 255, 255, 0.94)',
                                  color: '#2C2621',
                                  border: '1px solid #DFD7CC',
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  padding: '3px 10px',
                                  borderRadius: '999px'
                                }}
                              >
                                Tương đồng {p.similarity}%
                              </span>
                            )}

                            {isExactMatch && (
                              <span
                                style={{
                                  position: 'absolute',
                                  bottom: '12px',
                                  left: '12px',
                                  backgroundColor: '#EEF2EC',
                                  color: '#4A6344',
                                  border: '1px solid #D5E0D2',
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  padding: '3px 10px',
                                  borderRadius: '999px'
                                }}
                              >
                                Đồng điệu phong cách
                              </span>
                            )}
                          </div>

                          <div style={{ padding: '16px 18px 10px' }}>
                            <div style={{ color: '#6E655D', fontSize: '12px', marginBottom: '5px' }}>
                              {catText}
                            </div>

                            <h3 style={{ color: '#2C2621', fontSize: '15px', fontWeight: 600, margin: '0 0 10px', lineHeight: 1.4 }}>
                              {p.name}
                            </h3>

                            <div style={{ color: theme.priceColor, fontWeight: 600, fontSize: '15.5px' }}>
                              {Number(p.price).toLocaleString('vi-VN')} VNĐ
                            </div>
                          </div>
                        </div>

                        <div style={{ padding: '12px 18px 18px', display: 'flex', gap: '8px' }}>
                          <Link
                            to={`/products/${p.id}`}
                            onClick={() => handleProductClick(p)}
                            className="fc-style-cta"
                            style={{
                              flex: 1,
                              padding: '9px 14px',
                              fontSize: '13px',
                              backgroundColor: theme.btnBg
                            }}
                          >
                            Xem chi tiết
                          </Link>

                          <button
                            type="button"
                            onClick={() => handleAddToCartWithTracking(p)}
                            className="fc-btn-secondary"
                            style={{ padding: '9px 12px', fontSize: '12.5px' }}
                          >
                            Thêm giỏ
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Khu vực gợi ý phối đồ đồng bộ phong cách */}
              {aiAnalysis && complementaryProducts.length > 0 && (
                <div className="fc-animate-in" style={{ marginTop: '44px', paddingTop: '28px', borderTop: '1px solid #E4DDD2' }}>
                  <div style={{ fontSize: '12px', fontWeight: 500, color: '#8C6D53', marginBottom: '4px' }}>
                    Gợi ý bài trí
                  </div>
                  <h3 style={{ color: '#2C2621', fontSize: '18px', fontWeight: 600, margin: '0 0 6px' }}>
                    Phối bộ đồng điệu phong cách {aiAnalysis.style_name}
                  </h3>
                  <p style={{ color: '#6E655D', fontSize: '13px', marginTop: 0, marginBottom: '20px' }}>
                    Các món nội thất cùng ngôn ngữ thiết kế giúp hoàn thiện tổng thể không gian sống của bạn.
                  </p>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(235px, 1fr))', gap: '20px' }}>
                    {complementaryProducts.map((cp) => {
                      const theme = getStyleTheme(cp.style_tag);
                      const catText = CATEGORY_LABELS[String(cp.category || '').toUpperCase()] || cp.category;
                      return (
                        <div
                          key={cp.id}
                          className="fc-card"
                          style={{
                            backgroundColor: theme.cardBg,
                            borderColor: theme.cardBorder
                          }}
                        >
                          <div>
                            <div className="fc-card-img-wrap" style={{ height: '165px' }}>
                              <img
                                src={getImageUrl(cp.image_url)}
                                alt={cp.name}
                                className="fc-card-img"
                              />
                            </div>
                            <div style={{ padding: '14px 16px 8px' }}>
                              <div style={{ fontSize: '11.5px', color: theme.badgeText, fontWeight: 500, marginBottom: '4px' }}>
                                {catText} · {theme.label}
                              </div>
                              <h4 style={{ color: '#2C2621', fontSize: '14px', fontWeight: 600, margin: '0 0 8px', height: '38px', overflow: 'hidden', lineHeight: 1.35 }}>
                                {cp.name}
                              </h4>
                              <div style={{ color: theme.priceColor, fontWeight: 600, fontSize: '14.5px' }}>
                                {Number(cp.price).toLocaleString('vi-VN')} VNĐ
                              </div>
                            </div>
                          </div>
                          <div style={{ padding: '10px 16px 16px' }}>
                            <Link
                              to={`/products/${cp.id}`}
                              onClick={() => handleProductClick(cp)}
                              className="fc-style-cta"
                              style={{
                                width: '100%',
                                boxSizing: 'border-box',
                                padding: '8px',
                                fontSize: '12.5px',
                                backgroundColor: theme.btnBg
                              }}
                            >
                              Xem phối cảnh
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          </div>
        </main>
      </div>

      {/* THÔNG TIN CỬA HÀNG Ở CUỐI TRANG */}
      <footer className="fc-footer">
        <div className="fc-footer-inner">
          <div>
            <h3 className="fc-footer-title">Furniture AI Store</h3>
            <p className="fc-footer-text">
              Không gian nội thất tinh giản ứng dụng công nghệ nhận diện thẩm mỹ AI, giúp bạn kiến tạo tổ ấm hài hòa và chuẩn gu.
            </p>
          </div>

          <div>
            <h4 className="fc-footer-title">Showroom &amp; liên hệ</h4>
            <p className="fc-footer-text">Địa chỉ: 54 Trần Văn Ơn, P. Hòa Khánh Bắc, Q. Liên Chiểu, TP. Đà Nẵng</p>
            <p className="fc-footer-text">Điện thoại tư vấn: 0905 686 868</p>
            <p className="fc-footer-text">Email: cskh@furnitureaistore.vn</p>
          </div>

          <div>
            <h4 className="fc-footer-title">Giờ mở cửa &amp; dịch vụ</h4>
            <p className="fc-footer-text">Thứ 2 – Chủ nhật: 08:00 – 21:00</p>
            <p className="fc-footer-text">Bảo hành chính hãng 12 tháng tận nơi</p>
            <p className="fc-footer-text">Giao hàng toàn quốc · Kiểm tra trước khi nhận</p>
          </div>
        </div>

        <div
          style={{
            maxWidth: '1280px',
            margin: '24px auto 0',
            paddingTop: '16px',
            borderTop: '1px solid #E2D9CC',
            fontSize: '12px',
            color: '#8E847A',
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px'
          }}
        >
          <span>© 2026 Furniture AI Store. Bản quyền được bảo lưu.</span>
          <span>Thiết kế &amp; trải nghiệm nội thất thông minh tại Đà Nẵng</span>
        </div>
      </footer>

      {/* THÔNG BÁO TOAST */}
      {toastMessage && (
        <div className="fc-toast" role="status">
          {toastMessage}
        </div>
      )}
    </div>
  );
}