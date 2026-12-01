import { isIsoDate, type DcaInput, type Frequency, type IsoDate, type PricePoint } from '../engine';

export interface RawForm {
  amount: string;
  frequency: string;
  startDate: string;
  endDate: string;
}

export type FormCheck =
  | { ok: true; input: DcaInput }
  | { ok: false; errors: Partial<Record<keyof RawForm, string>> };

const FREQUENCIES: readonly Frequency[] = ['daily', 'weekly', 'monthly'];

/** Validates the form against the loaded prices and turns it into engine input. */
export function checkForm(raw: RawForm, prices: readonly PricePoint[]): FormCheck {
  const errors: Partial<Record<keyof RawForm, string>> = {};

  const amount = Number(raw.amount.trim());
  if (raw.amount.trim() === '' || !Number.isFinite(amount) || amount <= 0) {
    errors.amount = 'Enter an amount greater than zero.';
  }

  if (!FREQUENCIES.includes(raw.frequency as Frequency)) {
    errors.frequency = 'Choose daily, weekly or monthly.';
  }

  const first = prices[0]?.date;
  const last = prices[prices.length - 1]?.date;
  if (!isIsoDate(raw.startDate)) errors.startDate = 'Enter a start date.';
  if (!isIsoDate(raw.endDate)) errors.endDate = 'Enter an end date.';
  if (!errors.startDate && !errors.endDate) {
    if (raw.startDate > raw.endDate) {
      errors.endDate = 'The end date must be on or after the start date.';
    } else if (first !== undefined && last !== undefined && (raw.endDate < first || raw.startDate > last)) {
      errors.startDate = `The file only has prices from ${first} to ${last}.`;
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    input: {
      prices,
      amountPerBuy: amount,
      frequency: raw.frequency as Frequency,
      startDate: raw.startDate as IsoDate,
      endDate: raw.endDate as IsoDate,
    },
  };
}
