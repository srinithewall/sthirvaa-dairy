import { redirect } from 'next/navigation';

// The public farm page lives at the site root now; keep old /farm links working.
export default function FarmRedirect() {
  redirect('/');
}
