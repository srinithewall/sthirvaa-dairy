'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

/** Old links to /review: the review is a pop-up now, so open it over Farm Chores. */
function OpenReview() {
  const router = useRouter();
  const month = useSearchParams().get('month');
  useEffect(() => {
    sessionStorage.setItem('open-review', month ?? '');
    router.replace('/activities');
  }, [router, month]);
  return null;
}

export default function ReviewPage() {
  return <Suspense fallback={null}><OpenReview /></Suspense>;
}
