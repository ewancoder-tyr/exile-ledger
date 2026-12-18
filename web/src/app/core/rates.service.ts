import { Injectable, signal } from '@angular/core';
import type { AnchorRates } from './unit';

/** Today's anchor rates, for showing a value in all three currencies. ViewService keeps it in step with the context; it has no
 *  dependencies of its own, so any small component can read it. */
@Injectable({ providedIn: 'root' })
export class RatesService {
  readonly rates = signal<AnchorRates>({ exPerDiv: null, chaosPerDiv: null });
}
