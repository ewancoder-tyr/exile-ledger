import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { SignInPanelComponent } from './sign-in-panel.component';
import { GoreLoaderComponent } from '../shared/gore-loader.component';
import { tr } from '../core/i18n';

/** Route data on a personal page: how the sign-in panel names it. */
export interface PersonalRouteData {
  signIn?: { heading: string; what: string };
}

/**
 * Parent route of the personal pages. Renders the page only when signed in, so its API calls never go out
 * anonymously; otherwise shows the sign-in panel. Signing in swaps the page in without a reload.
 */
@Component({
  selector: 'app-signed-in-gate',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, SignInPanelComponent, GoreLoaderComponent],
  template: `
    @if (auth.signedIn()) {
      <router-outlet />
    } @else if (auth.ready()) {
      <app-sign-in-panel [heading]="data().heading" [what]="data().what" />
    } @else {
      <app-gore-loader />
    }
  `,
})
export class SignedInGate {
  protected readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly nav = toSignal(inject(Router).events.pipe(filter((e) => e instanceof NavigationEnd), map(() => this.childData())), {
    initialValue: this.childData(),
  });
  protected readonly data = computed(() => this.nav() ?? { heading: tr('Sign in', 'Вход'), what: tr('this page', 'эту страницу') });

  private childData(): PersonalRouteData['signIn'] {
    let r = this.route.snapshot.firstChild;
    while (r?.firstChild) r = r.firstChild;
    return (r?.data as PersonalRouteData | undefined)?.signIn;
  }
}
