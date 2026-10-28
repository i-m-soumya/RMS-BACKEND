import db from '../../db/connection.js';

function roundedTax(subtotal, rate) {
  return Number((Number(subtotal || 0) * Number(rate || 0) / 100).toFixed(2));
}

export async function getRestaurantReports(req, res, next) {
  try {
    const restaurantId = req.user.restaurantId;
    const { start_date: startDate, end_date: endDate } = req.query;
    if (!restaurantId) return res.status(403).json({ error: 'Restaurant context is required' });

    const paidBills = db('bills as b')
      .join('bill_line_items as bli', 'bli.bill_id', 'b.id')
      .where({
        'b.restaurant_id': restaurantId,
        'b.is_active': 1,
        'b.payment_status': 'paid',
      })
      .whereNotNull('b.paid_at')
      .whereRaw('DATE(b.paid_at) BETWEEN ? AND ?', [startDate, endDate]);

    const [billRows, itemRows] = await Promise.all([
      paidBills.clone()
        .select(
          'b.id',
          'b.payment_method',
          db.raw("DATE_FORMAT(b.paid_at, '%Y-%m-%d') as paid_date"),
          'b.cgst_rate_snapshot',
          'b.sgst_rate_snapshot',
          'b.igst_rate_snapshot',
        )
        .sum({
          subtotal: 'bli.item_subtotal',
          addons_total: 'bli.addons_total',
          line_total: 'bli.line_total',
        })
        .groupBy('b.id', 'b.payment_method', db.raw('DATE(b.paid_at)'), 'b.cgst_rate_snapshot', 'b.sgst_rate_snapshot', 'b.igst_rate_snapshot'),
      paidBills.clone()
        .select('bli.item_name')
        .sum({
          quantity: 'bli.quantity',
          subtotal: 'bli.item_subtotal',
          addons_total: 'bli.addons_total',
          sales: 'bli.line_total',
        })
        .groupBy('bli.item_name')
        .orderBy('sales', 'desc')
        .orderBy('bli.item_name', 'asc'),
    ]);

    const dailyByDate = new Map();
    const paymentByMethod = new Map();
    const gstByDate = new Map();
    for (const bill of billRows) {
      const subtotal = Number(bill.subtotal || 0);
      const addons = Number(bill.addons_total || 0);
      const lineTotal = Number(bill.line_total || 0);
      const cgst = roundedTax(subtotal, bill.cgst_rate_snapshot);
      const sgst = roundedTax(subtotal, bill.sgst_rate_snapshot);
      const igst = roundedTax(subtotal, bill.igst_rate_snapshot);
      const taxTotal = Number((cgst + sgst + igst).toFixed(2));
      const date = String(bill.paid_date).slice(0, 10);

      const daily = dailyByDate.get(date) || { date, subtotal: 0, addons_total: 0, sales: 0, cgst: 0, sgst: 0, igst: 0, tax: 0, total: 0 };
      daily.subtotal += subtotal;
      daily.addons_total += addons;
      daily.sales += lineTotal;
      daily.cgst += cgst;
      daily.sgst += sgst;
      daily.igst += igst;
      daily.tax += taxTotal;
      daily.total += lineTotal + taxTotal;
      dailyByDate.set(date, daily);

      const method = bill.payment_method || 'unknown';
      const payment = paymentByMethod.get(method) || { method, sales: 0, tax: 0, total: 0 };
      payment.sales += lineTotal;
      payment.tax += taxTotal;
      payment.total += lineTotal + taxTotal;
      paymentByMethod.set(method, payment);

      const gst = gstByDate.get(date) || { date, cgst: 0, sgst: 0, igst: 0, total: 0 };
      gst.cgst += cgst;
      gst.sgst += sgst;
      gst.igst += igst;
      gst.total += taxTotal;
      gstByDate.set(date, gst);
    }

    const roundRows = (rows) => rows.map((row) => Object.fromEntries(
      Object.entries(row).map(([key, value]) => [key, typeof value === 'number' ? Number(value.toFixed(2)) : value]),
    ));

    return res.json({
      data: {
        date_range: { start_date: startDate, end_date: endDate },
        daily_sales: roundRows([...dailyByDate.values()].sort((a, b) => a.date.localeCompare(b.date))),
        item_wise: itemRows.map((row) => ({
          item_name: row.item_name,
          quantity: Number(row.quantity),
          subtotal: Number(Number(row.subtotal || 0).toFixed(2)),
          addons_total: Number(Number(row.addons_total || 0).toFixed(2)),
          sales: Number(Number(row.sales || 0).toFixed(2)),
        })),
        payment_methods: roundRows([...paymentByMethod.values()].sort((a, b) => a.method.localeCompare(b.method))),
        gst: roundRows([...gstByDate.values()].sort((a, b) => a.date.localeCompare(b.date))),
      },
    });
  } catch (error) {
    return next(error);
  }
}
