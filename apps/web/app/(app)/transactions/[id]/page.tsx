'use client';
import { use } from 'react';
import { TransactionsScreen } from '@/components/transactions-screen';

/** Deep links (notifications, receipts) open the list with the details modal on top, as on the board. */
export default function TransactionDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <TransactionsScreen openId={id} />;
}
