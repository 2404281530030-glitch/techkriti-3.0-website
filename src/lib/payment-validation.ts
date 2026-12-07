export type GatewayOrder = { id: string; amount: number; currency: string; status: string };
export type GatewayPayment = { id: string; status: string; amount: number; order_id: string; currency: string };

export function isConfirmedPayment(payment: GatewayPayment, order: GatewayOrder) {
  return payment.status === 'captured' && payment.order_id === order.id &&
    payment.currency === 'INR' && order.currency === 'INR' &&
    Number.isSafeInteger(payment.amount) && payment.amount > 0 && payment.amount === order.amount;
}