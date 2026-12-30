// What a client reads when the server refuses a booking, or a move, onto a
// time they already hold (0327). The server's own sentence is English and has
// no time in it, so app versions that know the refusal build this one instead:
// the phone's language and the phone's time format.
import i18n from '@/lib/i18n';
import { formatDate } from '@/lib/format';
import { ownTimeClash, type PostgrestErrorLike } from '@/lib/bookingLogic';

export function ownTimeClashText(err: PostgrestErrorLike | null | undefined): string | null {
  const clash = ownTimeClash(err);
  if (!clash) return null;
  const t = i18n.t.bind(i18n) as (key: string, options?: Record<string, unknown>) => string;
  const service = clash.service ?? t('booking:errors.aBooking');
  const shop = clash.shop ?? t('booking:errors.aShop');
  return clash.startsAt
    ? t('booking:errors.ownTimeTaken', {
        service,
        shop,
        when: formatDate(clash.startsAt, 'weekdayDateTime'),
      })
    : t('booking:errors.ownTimeTakenNoWhen', { service, shop });
}
