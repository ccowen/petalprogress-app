import type { RouteObject } from "react-router";
import TextsSignupPage from "../pages/texts/TextsSignupPage";
import TextsSignInPage from "../pages/texts/TextsSignInPage";
import TextsWelcomePage from "../pages/texts/TextsWelcomePage";
import TextsAccountPage from "../pages/texts/TextsAccountPage";
import MandalaViewPage from "../pages/texts/MandalaViewPage";

/**
 * Prompted journal texts. Public (no RequireAuth): the account page checks
 * for a session itself, so the flow never loads Supabase in demo mode.
 * Shared by both surfaces — see src/routes.texts.tsx.
 */
export const textsRoutes: RouteObject[] = [
  { path: "guided-journal", element: <TextsSignupPage /> },
  { path: "guided-journal/signin", element: <TextsSignInPage /> },
  { path: "guided-journal/welcome", element: <TextsWelcomePage /> },
  { path: "guided-journal/account", element: <TextsAccountPage /> },
  { path: "guided-journal/mandala", element: <MandalaViewPage /> },
];
