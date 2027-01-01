/**
 * Map technical errors (Supabase, network) to user-friendly Arabic messages.
 * Keep the original error logged via logger; only the returned string is shown to the user.
 */

interface SupabaseLikeError {
  message?: string;
  code?: string;
  status?: number;
}

const isSupabaseError = (e: unknown): e is SupabaseLikeError =>
  typeof e === 'object' && e !== null && ('message' in e || 'code' in e);

/** What the server (or a service guard) says → what the user reads. First match wins. */
const SERVER_MESSAGES: readonly (readonly [RegExp, string, string])[] = [
  [
    /could not find the function|order_admin_notes.*(schema cache|does not exist)/,
    'هذه الأداة تعمل بعد تطبيق آخر تحديث على قاعدة البيانات.',
    'This tool works once the latest database update is applied.',
  ],
  [/technician_holds_cash/, 'استلم الفني الحالي مبلغاً نقدياً على هذا الطلب، فلا يمكن نقله إلى فني آخر.', 'The current technician has already collected cash on this order, so it can\'t be moved.'],
  [/cannot_assign_own_order/, 'لا يمكن إسناد الطلب إلى صاحبه.', "An order can't be assigned to its own customer."],
  [/technician_required/, 'أسند الطلب إلى فني أولاً.', 'Assign a technician first.'],
  [/order_is_closed/, 'الطلب مغلق، فلا يمكن تعديل هذا الجزء.', "The order is closed, so this can't be changed."],
  [/total_below_paid/, 'الإجمالي الجديد أقل من المبلغ المدفوع بالفعل.', 'The new total is less than what was already paid.'],
  [/nothing_to_refund/, 'لا يوجد مبلغ مدفوع على طلب ملغي لتسجيل رده.', 'There is no paid amount on a cancelled order to refund.'],
  [/invalid_date/, 'اكتب الموعد بهذا الشكل: 2027-01-31 16:30', 'Write the date like this: 2027-01-31 16:30'],
  [/reason_required/, 'اكتب السبب أولاً.', 'Write the reason first.'],
  [/task_already_exists/, 'هذه المهمة موجودة بالفعل على الطلب.', 'This task already exists on the order.'],
  [/user_not_found/, 'لم يتم العثور على الحساب.', 'Account not found.'],
  [/withdrawal_not_found/, 'لم يتم العثور على طلب السحب.', 'Withdrawal request not found.'],
  [/cannot_offer_on_own_order/, 'لا يمكنك تقديم عرض على طلبك الخاص.', "You can't offer on your own order."],
  [
    /cannot_deliver_own_order/,
    'لا يمكنك توصيل طلب أنت طرف فيه (كعميل أو فني).',
    "You can't deliver an order you're a party to (as customer or technician).",
  ],
  [/task_no_longer_available/, 'سبقك مندوب آخر إلى هذه المهمة.', 'Another courier already took this task.'],
  [/courier_unavailable/, 'فعّل حالة التوفر أولاً لاستلام المهام.', 'Turn on availability first to take tasks.'],
  [/not_eligible_(courier|technician)/, 'حسابك غير معتمد لهذا الإجراء بعد.', "Your account isn't approved for this yet."],
  [/offer_no_longer_open|offer_not_open|offer_not_found/, 'هذا العرض لم يعد متاحاً.', 'This offer is no longer available.'],
  [/order_no_longer_open|order_not_open|order is no longer available/, 'هذا الطلب لم يعد متاحاً.', 'This order is no longer available.'],
  [/order_not_found|order not found/, 'لم يتم العثور على الطلب.', 'Order not found.'],
  [/task_not_found/, 'لم يتم العثور على المهمة.', 'Task not found.'],
  [/amount_exceeds_total/, 'المبلغ أكبر من المتبقي على الطلب.', "The amount is more than what's left on the order."],
  [/invalid_amount|invalid_discount_amount/, 'المبلغ غير صحيح.', "The amount isn't valid."],
  [/order_not_payable/, 'لا يمكن تسجيل دفعة على هذا الطلب حالياً.', "A payment can't be recorded on this order now."],
  [/payment_required/, 'يجب تسديد المبلغ قبل هذه الخطوة.', 'Payment is required before this step.'],
  [/insufficient[_ ](wallet[_ ])?balance/, 'الرصيد غير كافٍ.', "Your balance isn't enough."],
  [/order_not_ready_for_return/, 'الطلب غير جاهز للإعادة بعد.', "The order isn't ready to be returned yet."],
  [/order_not_pickup/, 'هذا الطلب ليس من طلبات الاستلام والتوصيل.', "This isn't a pickup and delivery order."],
  [
    /invalid_(task_state|transition|stage)/,
    'تغيّرت الحالة. حدّث الصفحة وحاول مرة أخرى.',
    'The status has changed. Refresh and try again.',
  ],
  [/discount_usage_limit/, 'انتهى عدد مرات استخدام هذا الكود.', 'This code has reached its usage limit.'],
  [/discount_per_user_limit/, 'استخدمت هذا الكود من قبل.', "You've already used this code."],
  [/discount_min_order/, 'قيمة الطلب أقل من الحد الأدنى لهذا الكود.', "Your order is below this code's minimum."],
  [/account_blocked/, 'حسابك موقوف حالياً. تواصل مع الدعم.', 'Your account is suspended. Please contact support.'],
  [/invalid_addon/, 'إحدى الإضافات لم تعد متاحة. اختر الإضافات من جديد.', 'One of the add-ons is no longer available. Please choose again.'],
  [/verified documents need/, 'لتغيير وثائقك المعتمدة أعد إرسالها للمراجعة.', 'To change approved documents, send them for review again.'],
  [/only request this after|for security purposes/, 'انتظر قليلاً ثم اطلب كوداً جديداً.', 'Please wait a moment before asking for another code.'],
  [/unable to validate email|invalid email|email address.*invalid/, 'البريد الإلكتروني غير صحيح.', "The email address isn't valid."],
  [/timed? ?out|aborted/, 'الاتصال بطيء ولم يكتمل الطلب. حاول مرة أخرى.', "The connection is slow and the request didn't finish. Try again."],
  [/new password should be different/, 'اختر كلمة مرور مختلفة عن الحالية.', 'Choose a password different from the current one.'],
  [/invalid_discount_code/, 'كود الخصم غير صحيح أو منتهي.', 'This discount code is invalid or expired.'],
  [/last active super admin/, 'لا يمكن إيقاف آخر مدير عام في المنصة.', "The last active super admin can't be removed."],
  [/user is not staff/, 'هذا المستخدم ليس من فريق العمل.', "This user isn't on the team."],
  [/invoice is available only after/, 'تظهر الفاتورة بعد اكتمال الطلب.', 'The invoice is available once the order is completed.'],
  [/payment method.*locked/, 'لا يمكن تغيير طريقة الدفع في هذه المرحلة.', "The payment method can't be changed at this stage."],
  [/sent messages cannot be edited/, 'لا يمكن تعديل رسالة بعد إرسالها.', "A sent message can't be edited."],
  [/thread not found/, 'لم يتم العثور على المحادثة.', 'Conversation not found.'],
  [/start a chat with yourself/, 'لا يمكنك مراسلة نفسك.', "You can't message yourself."],
  [/empty[_ ]message/, 'اكتب رسالة أولاً.', 'Write a message first.'],
  [/image (upload|encoding) failed|refusing to upload empty/, 'تعذّر رفع الصورة. جرّب صورة أخرى.', "The image couldn't be uploaded. Try another one."],
  [/jwt expired|not[_ ]authenticated|user not authenticated|missing user id/, 'انتهت جلستك. سجّل الدخول مرة أخرى.', 'Your session has ended. Sign in again.'],
  [/too many/, 'محاولات كثيرة، يرجى المحاولة لاحقاً', 'Too many attempts, please try again later'],
  [/(invalid|expired|wrong|incorrect).*(code|otp|token)|(code|otp|token).*(invalid|expired|incorrect)/, 'الكود غير صحيح أو انتهت صلاحيته.', 'The code is wrong or has expired.'],
  [
    /forbidden|not allowed|admin only|admins only|permission denied|not a thread participant|does not own|not_order_(owner|technician)|not_handoff_party|not_allowed/,
    'ليس لديك صلاحية لهذا الإجراء',
    'You are not authorized for this action',
  ],
];

export const getFriendlyError = (error: unknown, language: 'ar' | 'en' = 'ar'): string => {
  if (!isSupabaseError(error)) {
    return language === 'ar' ? 'حدث خطأ غير متوقع' : 'An unexpected error occurred';
  }

  const message = (error.message || '').toLowerCase();
  const code = error.code || '';

  // Auth errors
  if (message.includes('invalid login credentials') || message.includes('invalid_credentials')) {
    return language === 'ar' ? 'بيانات الدخول غير صحيحة' : 'Invalid email or password';
  }
  if (message.includes('email not confirmed')) {
    return language === 'ar' ? 'يرجى تأكيد بريدك الإلكتروني أولاً' : 'Please confirm your email first';
  }
  if (message.includes('user already registered') || message.includes('already_registered')) {
    return language === 'ar' ? 'هذا البريد الإلكتروني مسجّل مسبقاً' : 'This email is already registered';
  }
  if (message.includes('password should be at least')) {
    return language === 'ar' ? 'كلمة المرور قصيرة جداً' : 'Password is too short';
  }
  if (message.includes('rate limit') || code === 'over_email_send_rate_limit') {
    return language === 'ar' ? 'محاولات كثيرة، يرجى المحاولة لاحقاً' : 'Too many attempts, please try again later';
  }

  const known = SERVER_MESSAGES.find(([pattern]) => pattern.test(message));
  if (known) return language === 'ar' ? known[1] : known[2];

  // Network
  if (message.includes('network') || message.includes('fetch') || message.includes('failed to send a request')) {
    return language === 'ar' ? 'تعذّر الاتصال بالخادم، تحقّق من الإنترنت' : 'Network error, check your connection';
  }

  // Postgres / RLS
  if (code === 'PGRST116') {
    return language === 'ar' ? 'لم يتم العثور على البيانات' : 'No data found';
  }
  if (code === '42501' || message.includes('row level security') || message.includes('row-level security') || message.includes('not authorized')) {
    return language === 'ar' ? 'ليس لديك صلاحية لهذا الإجراء' : 'You are not authorized for this action';
  }
  if (code === '23505') {
    return language === 'ar' ? 'هذه البيانات موجودة مسبقاً' : 'This record already exists';
  }
  if (code === '23503') {
    return language === 'ar' ? 'البيانات المرجعية غير موجودة' : 'Referenced record not found';
  }

  // Anything else that reads like database internals (a Postgres/PostgREST code,
  // or a bare identifier such as task_not_found) means nothing to a user.
  // The same goes for English developer text on an Arabic screen; messages the
  // app writes on purpose in Arabic pass through untouched.
  const isDatabaseCode = /^([0-9A-Z]{5}|PGRST\d+)$/.test(code) && code !== 'P0001';
  const isIdentifier = /^[a-z0-9]+(_[a-z0-9]+)+$/.test(message);
  const isTechnical = message.includes('non-2xx') || message.includes('[object');
  const isForeignText = language === 'ar' && !/[\u0600-\u06FF]/.test(message);
  if (isDatabaseCode || isIdentifier || isTechnical || isForeignText) {
    return language === 'ar'
      ? 'حدث خطأ غير متوقع. حاول مرة أخرى.'
      : 'Something went wrong. Please try again.';
  }

  return error.message || (language === 'ar' ? 'حدث خطأ' : 'An error occurred');
};
