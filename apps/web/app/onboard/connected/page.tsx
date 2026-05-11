'use client';

import { useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { CheckCircle2 } from 'lucide-react';

export default function ConnectedPage() {
  const params = useSearchParams();
  const router = useRouter();
  const processor = params.get('processor') ?? 'razorpay';
  const merchantId = params.get('merchantId') ?? '';

  useEffect(() => {
    const t = setTimeout(() => {
      router.push(`/score?processor=${processor}&merchantId=${merchantId}`);
    }, 1200);
    return () => clearTimeout(t);
  }, [processor, merchantId, router]);

  return (
    <section className="container max-w-2xl py-20">
      <Card className="card-glow">
        <CardContent className="p-10 flex flex-col items-center gap-3 text-center">
          <CheckCircle2 className="h-10 w-10 text-mint" />
          <div className="text-xl font-medium">Connected to {processor}</div>
          <p className="text-muted-foreground text-sm">
            Pulling your last 12 months of revenue. Your numbers will be encrypted in your browser
            before they leave your device.
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
