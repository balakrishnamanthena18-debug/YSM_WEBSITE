'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Coupon, Order } from '@/lib/db/schema';
import {
  createCouponAction,
  deleteCouponAction,
  toggleCouponStatusAction,
  updateCouponAction,
} from '@/app/actions/admin';

interface CouponsManagementViewProps {
  initialCoupons: Coupon[];
  orders?: Order[];
  discountSummary?: {
    totalDiscountGiven: number;
    couponOrdersCount: number;
  };
}

export function CouponsManagementView({
  initialCoupons,
  orders = [],
  discountSummary,
}: CouponsManagementViewProps) {
  const router = useRouter();
  const [coupons, setCoupons] = useState<Coupon[]>(initialCoupons);
  const [searchTerm, setSearchTerm] = useState('');
  const [isPending, startTransition] = useTransition();
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create / Edit Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [discountValue, setDiscountValue] = useState('');
  const [minOrderValue, setMinOrderValue] = useState('0');
  const [maxDiscount, setMaxDiscount] = useState('');
  const [usageLimit, setUsageLimit] = useState('');
  const [startDate, setStartDate] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const openCreateModal = () => {
    setEditingCoupon(null);
    setCode('');
    setDiscountType('percentage');
    setDiscountValue('');
    setMinOrderValue('0');
    setMaxDiscount('');
    setUsageLimit('');
    setStartDate('');
    setExpiresAt('');
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (c: Coupon) => {
    setEditingCoupon(c);
    setCode(c.code);
    setDiscountType(c.discountType);
    setDiscountValue(String(c.discountValue));
    setMinOrderValue(String(c.minOrderValue || 0));
    setMaxDiscount(c.maxDiscount ? String(c.maxDiscount) : '');
    setUsageLimit(c.usageLimit ? String(c.usageLimit) : '');
    setStartDate('');
    setExpiresAt(c.expiresAt ? c.expiresAt.slice(0, 10) : '');
    setIsActive(c.isActive);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const val = Number(discountValue);
    if (!Number.isFinite(val) || val <= 0) {
      setFormError('Discount value must be greater than zero.');
      return;
    }
    if (discountType === 'percentage' && val > 100) {
      setFormError('Percentage discount cannot exceed 100%.');
      return;
    }
    if (startDate && expiresAt && new Date(startDate) > new Date(expiresAt)) {
      setFormError('Expiry date must be on or after the start date.');
      return;
    }

    startTransition(async () => {
      if (editingCoupon) {
        const res = await updateCouponAction(editingCoupon.id, {
          discountType,
          discountValue: val,
          minOrderValue: Number(minOrderValue || 0),
          maxDiscountAmount: maxDiscount ? Number(maxDiscount) : undefined,
          maxUses: usageLimit ? Number(usageLimit) : undefined,
          startDate: startDate || undefined,
          expiresAt: expiresAt || undefined,
          isActive,
        });
        if (res.success) {
          setCoupons((prev) =>
            prev.map((item) =>
              item.id === editingCoupon.id
                ? {
                    ...item,
                    discountType,
                    discountValue: val,
                    minOrderValue: Number(minOrderValue || 0),
                    maxDiscount: maxDiscount ? Number(maxDiscount) : undefined,
                    usageLimit: usageLimit ? Number(usageLimit) : undefined,
                    expiresAt: expiresAt || undefined,
                    isActive,
                  }
                : item
            )
          );
          setModalOpen(false);
          setStatusMessage({ type: 'ok', text: `Coupon "${editingCoupon.code}" updated.` });
          router.refresh();
        } else {
          setFormError(res.error || 'Failed to update coupon.');
        }
      } else {
        const res = await createCouponAction({
          code,
          discountType,
          discountValue: val,
          minOrderValue: Number(minOrderValue || 0),
          maxDiscountAmount: maxDiscount ? Number(maxDiscount) : undefined,
          maxUses: usageLimit ? Number(usageLimit) : undefined,
          startDate: startDate || undefined,
          expiresAt: expiresAt || undefined,
          isActive,
        });
        if (res.success && res.coupon) {
          setCoupons((prev) => [
            {
              id: res.coupon!.id,
              code: res.coupon!.code,
              discountType: res.coupon!.discountType,
              discountValue: res.coupon!.discountValue,
              minOrderValue: res.coupon!.minOrderValue,
              maxDiscount: res.coupon!.maxDiscountAmount,
              usageLimit: res.coupon!.maxUses,
              timesUsed: 0,
              isActive: res.coupon!.isActive,
              expiresAt: res.coupon!.expiresAt,
              createdAt: res.coupon!.createdAt,
            },
            ...prev,
          ]);
          setModalOpen(false);
          setStatusMessage({ type: 'ok', text: `Coupon "${res.coupon.code}" created successfully.` });
          router.refresh();
        } else {
          setFormError(res.error || 'Failed to create coupon.');
        }
      }
    });
  };

  const handleDelete = (c: Coupon) => {
    startTransition(async () => {
      setStatusMessage(null);
      const res = await deleteCouponAction(c.id);
      if (res.success) {
        setCoupons((prev) => prev.filter((item) => item.id !== c.id));
        setStatusMessage({ type: 'ok', text: `Coupon "${c.code}" deleted.` });
        router.refresh();
      } else {
        setStatusMessage({ type: 'err', text: res.error || 'Failed to delete coupon.' });
      }
    });
  };

  // Compute coupon statistics
  const totalRedemptions = coupons.reduce((sum, c) => sum + (c.timesUsed || 0), 0);
  const activeCoupons = coupons.filter((c) => c.isActive).length;
  const couponOrders = orders.filter((o) => o.couponCode);
  const totalDiscountGiven = discountSummary
    ? discountSummary.totalDiscountGiven
    : couponOrders.reduce((sum, o) => sum + (o.discountAmount || 0), 0);

  const filteredCoupons = coupons.filter((c) =>
    c.code.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleToggle = (couponId: string) => {
    startTransition(async () => {
      setStatusMessage(null);
      const res = await toggleCouponStatusAction(couponId);
      if (res.success && res.coupon) {
        setCoupons((prev) =>
          prev.map((c) => (c.id === couponId ? { ...c, isActive: res.coupon!.isActive } : c))
        );
        setStatusMessage({ type: 'ok', text: `Coupon "${res.coupon.code}" status updated.` });
      } else {
        setStatusMessage({ type: 'err', text: res.error || 'Failed to update coupon status.' });
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Banner / Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-white border border-[#E3ECEA] shadow-xs">
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#586765] block">
            Active Discount Codes
          </span>
          <span className="text-3xl font-extrabold text-[#176B68] mt-1 block">
            {activeCoupons}
          </span>
          <p className="text-xs text-[#586765] mt-1">
            {coupons.length} total coupons configured in system
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-[#E3ECEA] shadow-xs">
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#586765] block">
            Lifetime Redemptions
          </span>
          <span className="text-3xl font-extrabold text-[#111817] mt-1 block">
            {totalRedemptions}
          </span>
          <p className="text-xs text-[#586765] mt-1">
            Applied during student checkout transactions
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-[#E3ECEA] shadow-xs">
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#586765] block">
            Promotional Savings Delivered
          </span>
          <span className="text-2xl font-extrabold text-[#0D7D7F] mt-1 block">
            ₹{totalDiscountGiven.toLocaleString('en-IN')}
          </span>
          <p className="text-xs text-[#586765] mt-1">
            Direct fee concessions granted to enrolled students
          </p>
        </div>
      </div>

      {statusMessage && (
        <div
          className={`p-3.5 rounded-xl text-xs border flex items-center justify-between ${
            statusMessage.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button
            onClick={() => setStatusMessage(null)}
            className="font-bold ml-2 cursor-pointer"
          >
            &times;
          </button>
        </div>
      )}

      {/* Filter / Search Bar + Create Coupon */}
      <div className="bg-white p-4 rounded-2xl border border-[#E3ECEA] shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="relative w-full sm:max-w-md">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#586765]">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
          </span>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search coupon code (e.g. YSM20, CAREER50)..."
            className="w-full pl-10 pr-4 py-2 text-xs rounded-xl border border-[#E3ECEA] bg-[#F8FAFA] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#16B6B8] focus:border-transparent transition-all"
          />
        </div>
        <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
          <span className="text-xs text-[#586765] font-mono">
            Showing {filteredCoupons.length} coupons
          </span>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 rounded-xl bg-[#176B68] hover:bg-[#104E4D] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            + Create Coupon
          </button>
        </div>
      </div>

      {/* Coupons Table */}
      <div className="overflow-x-auto bg-white rounded-2xl border border-[#E3ECEA] shadow-xs">
        <table className="w-full text-xs text-left">
          <thead className="bg-[#F8FAFA] border-b border-[#E3ECEA] text-[#586765] uppercase font-mono text-[10px]">
            <tr>
              <th className="py-3.5 px-4 font-bold">Voucher Code</th>
              <th className="py-3.5 px-4 font-bold">Discount Rule</th>
              <th className="py-3.5 px-4 font-bold">Constraints</th>
              <th className="py-3.5 px-4 font-bold">Usage / Limit</th>
              <th className="py-3.5 px-4 font-bold">Status</th>
              <th className="py-3.5 px-4 font-bold text-right">Toggle Active</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3ECEA]/60">
            {filteredCoupons.map((coupon) => (
              <tr key={coupon.id} className="hover:bg-[#F8FAFA] transition-colors">
                <td className="py-3.5 px-4">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm text-[#081716] px-2.5 py-1 rounded-lg bg-[#EBF7F5] border border-[#16B6B8]/30">
                      {coupon.code}
                    </span>
                  </div>
                  <span className="text-[10.5px] text-[#586765] block mt-1 font-mono">
                    ID: {coupon.id}
                  </span>
                </td>
                <td className="py-3.5 px-4">
                  <span className="font-bold text-[#111817] block">
                    {coupon.discountType === 'percentage'
                      ? `${coupon.discountValue}% OFF`
                      : `₹${coupon.discountValue.toLocaleString('en-IN')} FLAT OFF`}
                  </span>
                  <span className="text-[10.5px] text-[#586765]">
                    {coupon.discountType === 'percentage'
                      ? 'Proportional discount on cart total'
                      : 'Fixed cash deduction from cart'}
                  </span>
                </td>
                <td className="py-3.5 px-4 font-mono text-[11px]">
                  <div>Min Order: ₹{coupon.minOrderValue?.toLocaleString('en-IN') || '0'}</div>
                  {coupon.maxDiscount && (
                    <div className="text-[#586765]">
                      Max Cap: ₹{coupon.maxDiscount.toLocaleString('en-IN')}
                    </div>
                  )}
                </td>
                <td className="py-3.5 px-4 font-mono">
                  <span className="font-bold text-[#111817]">
                    {coupon.timesUsed || 0}
                  </span>
                  <span className="text-[#586765]">
                    {' '}/ {coupon.usageLimit ? coupon.usageLimit : 'Unlimited'}
                  </span>
                </td>
                <td className="py-3.5 px-4">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                      coupon.isActive
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-neutral-100 text-neutral-600 border border-neutral-200'
                    }`}
                  >
                    {coupon.isActive ? 'Active' : 'Disabled'}
                  </span>
                </td>
                <td className="py-3.5 px-4 text-right">
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(coupon)}
                      disabled={isPending}
                      className="px-2.5 py-1.5 rounded-xl font-semibold text-xs border border-[#E3ECEA] text-[#111817] hover:bg-[#F8FAFA] cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggle(coupon.id)}
                      disabled={isPending}
                      className={`px-3 py-1.5 rounded-xl font-bold text-xs transition-all cursor-pointer ${
                        coupon.isActive
                          ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                      }`}
                    >
                      {coupon.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                    {(coupon.timesUsed || 0) === 0 && (
                      <button
                        type="button"
                        onClick={() => handleDelete(coupon)}
                        disabled={isPending}
                        className="px-2.5 py-1.5 rounded-xl font-semibold text-xs border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Create / Edit Coupon Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E3ECEA] shadow-xl w-full max-w-lg p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E3ECEA] pb-3">
              <h2 className="text-lg font-bold text-[#111817]">
                {editingCoupon ? `Edit Coupon (${editingCoupon.code})` : 'Create Coupon'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-[#586765] hover:text-[#111817] text-lg font-bold cursor-pointer"
              >
                &times;
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveCoupon} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-[#111817] mb-1">Coupon Code *</label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingCoupon)}
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="e.g. YSM25"
                    className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA] font-mono uppercase disabled:bg-[#F8FAFA]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#111817] mb-1">Discount Type *</label>
                  <select
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as 'percentage' | 'fixed')}
                    className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA] bg-white"
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed Amount (₹)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#111817] mb-1">Discount Value *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    max={discountType === 'percentage' ? 100 : undefined}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    placeholder={discountType === 'percentage' ? '20' : '1500'}
                    className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#111817] mb-1">Minimum Order Amount (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={minOrderValue}
                    onChange={(e) => setMinOrderValue(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#111817] mb-1">Maximum Discount Cap (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={maxDiscount}
                    onChange={(e) => setMaxDiscount(e.target.value)}
                    placeholder="Optional"
                    className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#111817] mb-1">Usage Limit</label>
                  <input
                    type="number"
                    min="1"
                    value={usageLimit}
                    onChange={(e) => setUsageLimit(e.target.value)}
                    placeholder="Unlimited"
                    className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#111817] mb-1">Start Date</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#111817] mb-1">Expiry Date</label>
                  <input
                    type="date"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#E3ECEA]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-[#E3ECEA] text-[#176B68]"
                />
                <span className="font-semibold text-[#111817]">Active immediately</span>
              </label>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-[#E3ECEA]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#E3ECEA] text-[#111817] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="px-5 py-2 rounded-lg bg-[#176B68] hover:bg-[#104E4D] text-white font-bold cursor-pointer disabled:opacity-60"
                >
                  {isPending ? 'Saving...' : editingCoupon ? 'Save Changes' : 'Create Coupon'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
