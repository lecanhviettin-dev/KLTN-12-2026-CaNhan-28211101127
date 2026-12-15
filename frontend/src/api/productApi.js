import axiosClient from './axiosClient';

export const productApi = {
  getAll: (params) => {
    return axiosClient.get('/products', { params });
  },

  // Lấy chi tiết 1 sản phẩm theo ID
  getById: (id) => {
    return axiosClient.get(`/products/${id}`);
  },

  searchByImage: (imageFile) => {
    const formData = new FormData();
    formData.append('file', imageFile);
    return axiosClient.post('/products/search-by-image', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
  },
};