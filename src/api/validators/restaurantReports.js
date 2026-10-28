import { z } from 'zod';

function isCalendarDate(value) {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export const restaurantReportsQuerySchema = z.object({
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isCalendarDate, 'Use a valid calendar date'),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isCalendarDate, 'Use a valid calendar date'),
}).refine((value) => value.start_date <= value.end_date, {
  path: ['end_date'],
  message: 'end_date must not be before start_date',
});
