import { Pipe, PipeTransform } from '@angular/core';
import { fmtAgree, fmtCompact, fmtDate, fmtFixed, fmtInt, fmtPct, fmtPrice, fmtShare, fmtTime } from './format';

type Num = number | null | undefined;

@Pipe({ name: 'price' })
export class PricePipe implements PipeTransform {
  transform(v: Num): string { return fmtPrice(v); }
}

@Pipe({ name: 'pct' })
export class PctPipe implements PipeTransform {
  transform(v: Num, decimals = 1): string { return fmtPct(v, decimals); }
}

@Pipe({ name: 'share' })
export class SharePipe implements PipeTransform {
  transform(v: Num): string { return fmtShare(v); }
}

@Pipe({ name: 'compact' })
export class CompactPipe implements PipeTransform {
  transform(v: Num): string { return fmtCompact(v); }
}

@Pipe({ name: 'int' })
export class IntPipe implements PipeTransform {
  transform(v: Num): string { return fmtInt(v); }
}

@Pipe({ name: 'fixed' })
export class FixedPipe implements PipeTransform {
  transform(v: Num, decimals = 1): string { return fmtFixed(v, decimals); }
}

@Pipe({ name: 'tbTime' })
export class TbTimePipe implements PipeTransform {
  transform(t: Num, now?: number): string { return fmtTime(t, now); }
}

@Pipe({ name: 'tbDate' })
export class TbDatePipe implements PipeTransform {
  transform(t: Num): string { return fmtDate(t); }
}

@Pipe({ name: 'agree' })
export class AgreePipe implements PipeTransform {
  transform(agree: Num, n: Num): string { return fmtAgree(agree, n); }
}

export const FORMAT_PIPES = [PricePipe, PctPipe, SharePipe, CompactPipe, IntPipe, FixedPipe, TbTimePipe, TbDatePipe, AgreePipe] as const;
