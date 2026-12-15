import axiosClient from './axiosClient';

export const paymentApi = {
  // Bước 1: Gọi API checkout tạo đơn hàng trong Database để lấy order_id
  createOrder: (orderData) => {
    return axiosClient.post('/orders/checkout', orderData);
  },

  // Bước 2: Truyền order_id vào URL để Backend sinh link VNPAY Sandbox
  createVnpayUrl: (orderId, paymentData) => {
    return axiosClient.post(`/payments/create-vnpay-url/${orderId}`, paymentData);
  },
};