'use client';

import React, { createContext, useContext, useCallback, useSyncExternalStore } from 'react';
import { Course } from '@/lib/db/schema';

export interface CartItem {
  id: string;
  courseId: string;
  slug: string;
  title: string;
  category: string;
  price: number;
  discountPrice: number;
  thumbnailUrl: string;
}

interface CartContextType {
  cart: CartItem[];
  wishlist: string[]; // courseIds
  addToCart: (course: Course) => void;
  removeFromCart: (courseId: string) => void;
  clearCart: () => void;
  isInCart: (courseId: string) => boolean;
  toggleWishlist: (courseId: string) => void;
  isInWishlist: (courseId: string) => boolean;
  cartCount: number;
  cartSubtotal: number;
  cartTotal: number;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

const CART_STORAGE_KEY = 'ysm_lms_cart_v1';
const WISHLIST_STORAGE_KEY = 'ysm_lms_wishlist_v1';
const STORAGE_SYNC_EVENT = 'ysm-cart-storage-sync';

const EMPTY_CART: CartItem[] = [];
const EMPTY_WISHLIST: string[] = [];

let cachedCartRaw: string | null = null;
let cachedCartValue: CartItem[] = EMPTY_CART;

let cachedWishlistRaw: string | null = null;
let cachedWishlistValue: string[] = EMPTY_WISHLIST;

function subscribeToStorage(callback: () => void) {
  if (typeof window === 'undefined') return () => {};
  const handleStorage = (event: StorageEvent) => {
    if (
      event.key === null ||
      event.key === CART_STORAGE_KEY ||
      event.key === WISHLIST_STORAGE_KEY
    ) {
      callback();
    }
  };
  window.addEventListener('storage', handleStorage);
  window.addEventListener(STORAGE_SYNC_EVENT, callback);
  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(STORAGE_SYNC_EVENT, callback);
  };
}

function getCartSnapshot(): CartItem[] {
  if (typeof window === 'undefined') return EMPTY_CART;
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (raw === cachedCartRaw) return cachedCartValue;
    cachedCartRaw = raw;
    cachedCartValue = raw ? (JSON.parse(raw) as CartItem[]) : EMPTY_CART;
    return cachedCartValue;
  } catch {
    return EMPTY_CART;
  }
}

function getWishlistSnapshot(): string[] {
  if (typeof window === 'undefined') return EMPTY_WISHLIST;
  try {
    const raw = localStorage.getItem(WISHLIST_STORAGE_KEY);
    if (raw === cachedWishlistRaw) return cachedWishlistValue;
    cachedWishlistRaw = raw;
    cachedWishlistValue = raw ? (JSON.parse(raw) as string[]) : EMPTY_WISHLIST;
    return cachedWishlistValue;
  } catch {
    return EMPTY_WISHLIST;
  }
}

function getServerCartSnapshot(): CartItem[] {
  return EMPTY_CART;
}

function getServerWishlistSnapshot(): string[] {
  return EMPTY_WISHLIST;
}

function writeStorageArray<T>(key: string, value: T[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new Event(STORAGE_SYNC_EVENT));
  } catch (e) {
    console.error(`Failed to save ${key} to storage:`, e);
  }
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const cart = useSyncExternalStore(
    subscribeToStorage,
    getCartSnapshot,
    getServerCartSnapshot
  );
  const wishlist = useSyncExternalStore(
    subscribeToStorage,
    getWishlistSnapshot,
    getServerWishlistSnapshot
  );

  const addToCart = useCallback((course: Course) => {
    const current = getCartSnapshot();
    if (current.some((item) => item.courseId === course.id)) {
      return;
    }
    const next: CartItem[] = [
      ...current,
      {
        id: `cart_${course.id}`,
        courseId: course.id,
        slug: course.slug,
        title: course.title,
        category: course.categoryName,
        price: course.price,
        discountPrice: course.discountPrice,
        thumbnailUrl: course.thumbnailUrl,
      },
    ];
    writeStorageArray(CART_STORAGE_KEY, next);
  }, []);

  const removeFromCart = useCallback((courseId: string) => {
    const current = getCartSnapshot();
    writeStorageArray(
      CART_STORAGE_KEY,
      current.filter((item) => item.courseId !== courseId)
    );
  }, []);

  const clearCart = useCallback(() => {
    writeStorageArray(CART_STORAGE_KEY, EMPTY_CART);
  }, []);

  const isInCart = useCallback(
    (courseId: string) => cart.some((item) => item.courseId === courseId),
    [cart]
  );

  const toggleWishlist = useCallback((courseId: string) => {
    const current = getWishlistSnapshot();
    const next = current.includes(courseId)
      ? current.filter((id) => id !== courseId)
      : [...current, courseId];
    writeStorageArray(WISHLIST_STORAGE_KEY, next);
  }, []);

  const isInWishlist = useCallback(
    (courseId: string) => wishlist.includes(courseId),
    [wishlist]
  );

  const cartSubtotal = cart.reduce((sum, item) => sum + item.price, 0);
  const cartTotal = cart.reduce((sum, item) => sum + item.discountPrice, 0);

  return (
    <CartContext.Provider
      value={{
        cart,
        wishlist,
        addToCart,
        removeFromCart,
        clearCart,
        isInCart,
        toggleWishlist,
        isInWishlist,
        cartCount: cart.length,
        cartSubtotal,
        cartTotal,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}
