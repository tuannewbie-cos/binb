/**
 * BinB Landing Page Script (index.html)
 * - Initializes shared theme controls & keyboard shortcuts
 * - Watches Firebase Auth state (or DEMO_MODE session) and swaps CTA to "Vào dự án"
 */

import './theme.js';
import { watchAuthState } from './firebase-config.js';

const guestHeaderActions = document.getElementById('header-guest-actions');
const authedHeaderActions = document.getElementById('header-authed-actions');
const guestHeroActions = document.getElementById('hero-guest-actions');
const authedHeroActions = document.getElementById('hero-authed-actions');

function updateAuthUI(user) {
  const isSignedIn = Boolean(user);

  if (guestHeaderActions) guestHeaderActions.hidden = isSignedIn;
  if (authedHeaderActions) authedHeaderActions.hidden = !isSignedIn;
  if (guestHeroActions) guestHeroActions.hidden = isSignedIn;
  if (authedHeroActions) authedHeroActions.hidden = !isSignedIn;
}

watchAuthState(updateAuthUI);
