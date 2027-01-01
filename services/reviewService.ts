import { supabase } from './supabaseClient';
import { logger } from '../utils/logger';

export interface Review {
  id: string;
  order_id: string;
  user_id: string;
  technician_id: string | null;
  rating: number;
  comment?: string;
  created_at?: string;
}

export const submitReview = async (
  orderId: string,
  userId: string,
  technicianId: string | null,
  rating: number,
  comment?: string
): Promise<Review> => {
  if (rating < 1 || rating > 5) throw new Error('Rating must be 1-5');
  const { data, error } = await supabase
    .from('reviews')
    .insert({ order_id: orderId, user_id: userId, technician_id: technicianId, rating, comment: comment?.trim() || null })
    .select()
    .single();
  if (error) throw error;
  return data;
};

/** Insert the review, or update it in place if the customer already rated
 *  this order — lets the customer revise stars/comment after submitting. */
export const upsertReview = async (
  orderId: string,
  userId: string,
  technicianId: string | null,
  rating: number,
  comment?: string
): Promise<Review> => {
  if (rating < 1 || rating > 5) throw new Error('Rating must be 1-5');
  const existing = await getReviewByOrder(orderId, userId);
  if (existing) {
    const { data, error } = await supabase
      .from('reviews')
      .update({ rating, comment: comment?.trim() || null })
      .eq('id', existing.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }
  return submitReview(orderId, userId, technicianId, rating, comment);
};

export const getReviewByOrder = async (orderId: string, userId: string): Promise<Review | null> => {
  const { data, error } = await supabase
    .from('reviews')
    .select('*')
    .eq('order_id', orderId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    logger.error('getReviewByOrder', error);
    return null;
  }
  return data;
};

export interface TechnicianRatingSummary {
  technician_id: string;
  average_rating: number;
  rating_count: number;
  last_rated_at?: string | null;
}

/** Aggregate average + count for a technician. Reads from the
 *  `technician_rating_summary` view; cheap and safe to call from a profile. */
export const getTechnicianRating = async (
  technicianId: string
): Promise<TechnicianRatingSummary | null> => {
  const { data, error } = await supabase
    .from('technician_rating_summary')
    .select('*')
    .eq('technician_id', technicianId)
    .maybeSingle();
  if (error) {
    logger.warn('getTechnicianRating', error);
    throw error;
  }
  return data as TechnicianRatingSummary | null;
};

export interface TechnicianReview extends Review {
  customer_name?: string | null;
}

/** Recent reviews for a technician — used on the technician public profile. */
export const listTechnicianReviews = async (
  technicianId: string,
  limit = 20
): Promise<TechnicianReview[]> => {
  const { data, error } = await supabase
    .from('reviews')
    .select('id, order_id, user_id, technician_id, rating, comment, created_at')
    .eq('technician_id', technicianId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) {
    logger.warn('listTechnicianReviews', error);
    throw error;
  }
  return (data ?? []) as TechnicianReview[];
};

/** Admin-only feed; reads from `admin_ratings_feed` which respects RLS. */
export const adminListRatings = async (limit = 200) => {
  const { data, error } = await supabase
    .from('admin_ratings_feed')
    .select('*')
    .limit(limit);
  if (error) throw error;
  const rows = data ?? [];
  const technicianIds = [...new Set(rows.map((r) => r.technician_id).filter(Boolean))];
  if (technicianIds.length === 0) return rows;

  // Names are a nicety: the feed still shows if this lookup fails.
  const { data: technicians, error: namesError } = await supabase
    .from('technicians')
    .select('user_id, full_name')
    .in('user_id', technicianIds);
  if (namesError) logger.warn('adminListRatings technician names', namesError);
  const names = new Map((technicians ?? []).map((t) => [t.user_id, t.full_name]));
  return rows.map((r) => ({ ...r, technician_name: names.get(r.technician_id) ?? null }));
};
