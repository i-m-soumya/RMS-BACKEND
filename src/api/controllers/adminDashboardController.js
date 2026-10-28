import db from '../../db/connection.js';

function todayInTimeZone(timeZone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export async function getAdminDashboardSnapshot(req, res, next) {
  try {
    const restaurantId = req.user.restaurantId;
    const restaurant = await db('restaurants').where('id', restaurantId).select('timezone').first();
    const timeZone = restaurant?.timezone || 'UTC';
    const today = todayInTimeZone(timeZone);

    const [{ count: activeSessions }, { count: ordersInProgress }, billRows, [topItem]] = await Promise.all([
      db('sessions').where({ restaurant_id: restaurantId, status: 'active' }).count({ count: '*' }).first(),
      db('orders').where('restaurant_id', restaurantId).whereNotIn('status', ['served', 'rejected', 'excluded_from_bill']).countDistinct({ count: 'id' }).first(),
      db('bills as b')
        .join('bill_line_items as bli', 'bli.bill_id', 'b.id')
        .where({ 'b.restaurant_id': restaurantId, 'b.is_active': 1, 'b.payment_status': 'paid' })
        .whereRaw('DATE(CONVERT_TZ(b.paid_at, ?, ?)) = ?', ['+00:00', timeZone, today])
        .select('b.id', 'b.cgst_rate_snapshot', 'b.sgst_rate_snapshot', 'b.igst_rate_snapshot')
        .sum({ line_total: 'bli.line_total', taxable_subtotal: 'bli.item_subtotal' })
        .groupBy('b.id', 'b.cgst_rate_snapshot', 'b.sgst_rate_snapshot', 'b.igst_rate_snapshot'),
      db('bills as b')
        .join('bill_line_items as bli', 'bli.bill_id', 'b.id')
        .where({ 'b.restaurant_id': restaurantId, 'b.is_active': 1, 'b.payment_status': 'paid' })
        .whereRaw('DATE(CONVERT_TZ(b.paid_at, ?, ?)) = ?', ['+00:00', timeZone, today])
        .select('bli.item_name as name')
        .sum({ quantity: 'bli.quantity' })
        .groupBy('bli.item_name')
        .orderBy('quantity', 'desc')
        .orderBy('bli.item_name', 'asc')
        .limit(1),
    ]);

    const revenueToday = billRows.reduce((total, bill) => {
      const taxableSubtotal = Number(bill.taxable_subtotal || 0);
      const tax = ['cgst', 'sgst', 'igst'].reduce((sum, component) => (
        sum + Number((taxableSubtotal * Number(bill[`${component}_rate_snapshot`] || 0) / 100).toFixed(2))
      ), 0);
      return total + Number(bill.line_total || 0) + tax;
    }, 0);
    return res.json({
      activeSessions: Number(activeSessions || 0),
      ordersInProgress: Number(ordersInProgress || 0),
      revenueToday: Number(revenueToday.toFixed(2)),
      topItemToday: topItem ? { name: topItem.name, quantity: Number(topItem.quantity || 0) } : null,
    });
  } catch (error) {
    next(error);
  }
}
