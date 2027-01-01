import { useCallback, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Avatar,
  Button,
  Card,
  Chip,
  Divider,
  Icon,
  SegmentedButtons,
  Text,
  TouchableRipple,
  useTheme,
} from 'react-native-paper';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { withScreenErrorBoundary } from '@/components/ScreenErrorBoundary';
import { FavoriteButton } from '@/components/FavoriteButton';
import { PunchCard } from '@/components/PunchCard';
import { Stars } from '@/components/Stars';
import { avatarUrl, initialsOf } from '@/lib/avatars';
import { BookingPolicy, BookingService, useBusinessBookingInfo } from '@/lib/booking';
import { BookableProvider, useBookableProviders } from '@/lib/schedules';
import { BusinessReview, useBusinessReviews, useMemberRating } from '@/lib/reviews';
import { useLoyaltyProgram, useMyLoyalty } from '@/lib/loyalty';
import {
  useBusinessBookingEnabled,
  useBusinessPublic,
  useBusinessWebsite,
} from '@/lib/businessDetail';
import { websiteHref } from '@/lib/website';
import * as Linking from 'expo-linking';
import { portfolioImageUrl, useBusinessPortfolio } from '@/lib/portfolio';
import { BusinessProduct, useBusinessProducts } from '@/lib/products';
import { ProductCard, ProductSheet } from '@/components/ProductCard';
import { useBusinessTypeLabel, useServiceCategoryLabel } from '@/lib/businesses';
import { useBusinessAcceptsWalkIns } from '@/lib/walkIn';
import { useFormat } from '@/lib/format';

// Map key for services with no category; shown as t('business.otherCategory').
const OTHER_CATEGORY = '\u0000other';

type Tab = 'profile' | 'reviews' | 'deals';

// One tappable barber row with an inline rating summary (own hook per row so the
// rating loads independently). Opens the full barber profile.
function BarberRow({ businessId, provider }: { businessId: string; provider: BookableProvider }) {
  const theme = useTheme();
  const { t } = useTranslation('discover');
  const { data: rating } = useMemberRating(businessId, provider.id);
  const avg = rating?.avg_rating ?? null;
  const count = rating?.review_count ?? 0;
  const uri = avatarUrl(provider.avatar_path);
  return (
    <TouchableRipple
      onPress={() =>
        router.push({
          pathname: '/(app)/provider/[userId]',
          params: { userId: provider.id, businessId, name: provider.name },
        })
      }
    >
      <View style={styles.barberRow}>
        {uri ? (
          <Avatar.Image size={44} source={{ uri }} />
        ) : (
          <Avatar.Text size={44} label={initialsOf(provider.name)} />
        )}
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text variant="bodyLarge" style={{ fontWeight: '600' }}>
            {provider.name}
          </Text>
          {count > 0 && avg != null ? (
            <View style={styles.barberRating}>
              <Stars value={avg} size={13} />
              <Text variant="bodySmall" style={{ marginLeft: 6, color: theme.colors.onSurfaceVariant }}>
                {avg.toFixed(1)} ({count})
              </Text>
            </View>
          ) : (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}>
              {t('reviews.noReviews')}
            </Text>
          )}
        </View>
        <Icon source="chevron-right" size={22} color={theme.colors.onSurfaceVariant} />
      </View>
    </TouchableRipple>
  );
}

// A single review entry. In the location-wide list we also show which barber it
// was for (showMember); when filtered to one member that's redundant.
function ReviewCard({ review, showMember }: { review: BusinessReview; showMember: boolean }) {
  const theme = useTheme();
  const f = useFormat();
  return (
    <Card style={styles.section} mode="outlined">
      <Card.Content>
        <View style={styles.reviewHead}>
          <Stars value={review.rating} size={14} />
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {f.date(new Date(review.created_at), 'date')}
          </Text>
        </View>
        {showMember ? (
          <Text variant="labelSmall" style={{ color: theme.colors.primary, marginTop: 4 }}>
            {review.member_name}
          </Text>
        ) : null}
        {review.body ? (
          <Text variant="bodyMedium" style={{ marginTop: 6 }}>
            {review.body}
          </Text>
        ) : null}
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 6 }}>
          — {review.reviewer_name}
        </Text>
      </Card.Content>
    </Card>
  );
}

// Whether a policy has anything worth showing the client.
function hasPolicy(p: BookingPolicy): boolean {
  return (
    !!p.cancellation_window_hours ||
    p.no_show_fee > 0 ||
    p.late_cancel_fee > 0 ||
    !!p.cancellation_policy
  );
}

// Business profile — the customer taps a business on Book and lands here first.
// The identity header + service menu stay OUTSIDE the tab system so a client who
// just wants to book goes straight from a service into the booking flow. The
// secondary info (Profile = locations/contact/team/policy, Reviews, Deals) lives
// behind a simple tab nav below the service menu.
function BusinessProfileScreen() {
  const theme = useTheme();
  const { t } = useTranslation(['discover', 'common']);
  const f = useFormat();
  const typeLabel = useBusinessTypeLabel();
  const categoryLabel = useServiceCategoryLabel();
  const { businessId, name, type, logo_url, description } = useLocalSearchParams<{
    businessId: string;
    name?: string;
    type?: string;
    logo_url?: string;
    description?: string;
  }>();
  const { data: info, isLoading, error } = useBusinessBookingInfo(businessId);
  const providers = useBookableProviders(businessId).data ?? [];
  const { data: loyalty } = useLoyaltyProgram(businessId);
  const { data: myLoyalty } = useMyLoyalty(businessId);
  const { data: pub } = useBusinessPublic(businessId);
  // Shown as the owner typed it; opened as http(s) only (lib/website.ts).
  const { data: website } = useBusinessWebsite(businessId);
  const websiteLink = websiteHref(website);
  // 0120/0126: a business on a Mirror-only plan is not bookable through LUX.
  // Discovery already filters these out, but this screen is still reachable
  // from a saved favorite, a deep link, or a QR code — and it paints its header
  // from route params, so without this check it would render a complete
  // booking surface that the server refuses at the last step.
  //
  // All five call sites below hide the booking path ONLY on a definite 'disabled'.
  // 'enabled' covers the in-flight check too, so the CTA never flickers; a check
  // that failed outright is 'unknown', and this screen deliberately keeps
  // browsing open on it — one RPC hiccup must not make a real salon look shut.
  // The booking ACTION is where 'unknown' is taken seriously: the wizard
  // re-checks before it sends (app/(app)/book/[businessId].tsx).
  const { entitlement } = useBusinessBookingEnabled(businessId);
  const canBook = entitlement !== 'disabled';
  // 0244: walk-in requests are opt-in per shop. Shown only on a definite yes —
  // a check that is loading or failed leaves the page as it was.
  const { data: acceptsWalkIns } = useBusinessAcceptsWalkIns(businessId);
  const canWalkIn = canBook && acceptsWalkIns === true;
  // 0246: newest portfolio photos across the shop's barbers. Empty (or a
  // failed read) hides the strip.
  const recentWorkQuery = useBusinessPortfolio(businessId, 12);
  const recentWork = recentWorkQuery.data ?? [];
  const refetchRecentWork = recentWorkQuery.refetch;
  useFocusEffect(
    useCallback(() => {
      void refetchRecentWork();
    }, [refetchRecentWork]),
  );
  // 0247: the shop's product shelf. Empty (or a failed read) hides the section.
  const products = useBusinessProducts(businessId).data ?? [];
  const [openProduct, setOpenProduct] = useState<BusinessProduct | null>(null);

  // Header identity: route params (from discovery) give an instant first paint;
  // business_public fills the gaps and is the ONLY source on a cold deep link/QR.
  const dName = name ?? pub?.name;
  const dType = type ?? pub?.type;
  const dLogo = logo_url ?? pub?.logo_url ?? null;
  const dDesc = description ?? pub?.description;

  const [tab, setTab] = useState<Tab>('profile');
  // null = location-wide ("All"); otherwise filter reviews to one team member.
  const [reviewMember, setReviewMember] = useState<string | null>(null);
  const { reviews, isLoading: reviewsLoading } = useBusinessReviews(
    businessId,
    providers.map((p) => ({ id: p.id, name: p.name })),
  );
  const shownReviews = reviewMember
    ? reviews.filter((r) => r.member_id === reviewMember)
    : reviews;

  const locations = info?.locations ?? [];
  const hasDeals = !!loyalty?.is_active;

  // Loyalty progress (display-only; redemption ships with payments).
  const loyaltyToNext =
    myLoyalty && myLoyalty.reward_every > 0
      ? myLoyalty.completed_visits % myLoyalty.reward_every
      : 0;
  const loyaltyAvailable =
    myLoyalty && myLoyalty.reward_every > 0
      ? Math.floor(myLoyalty.completed_visits / myLoyalty.reward_every) - myLoyalty.rewards_redeemed
      : 0;
  // At the exact moment a card is filled, completed_visits % reward_every is 0.
  // Show a FULL card ("Card complete") rather than an empty "0 of N" that reads
  // like a reset right after the customer earned a reward.
  const cardComplete =
    !!myLoyalty && myLoyalty.reward_every > 0 && loyaltyToNext === 0 && myLoyalty.completed_visits > 0;
  const punchFilled = cardComplete && myLoyalty ? myLoyalty.reward_every : loyaltyToNext;

  // Group the service menu by category for a scannable, "menu"-style layout.
  // Services with no category fall under "Other" (OTHER_CATEGORY).
  const grouped = useMemo(() => {
    const map = new Map<string, BookingService[]>();
    for (const s of info?.services ?? []) {
      const key = s.category?.trim() || OTHER_CATEGORY;
      const list = map.get(key) ?? [];
      list.push(s);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [info?.services]);

  const goBook = (serviceId?: string) =>
    router.push({
      pathname: '/(app)/book/[businessId]',
      params: { businessId, ...(dName ? { name: dName } : {}), ...(serviceId ? { serviceId } : {}) },
    });

  const goWalkIn = () =>
    router.push({
      pathname: '/(app)/walk-in/[businessId]',
      params: { businessId, ...(dName ? { name: dName } : {}) },
    });

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Appbar.Header mode="small" elevated>
        <Appbar.BackAction onPress={() => router.back()} />
        <Appbar.Content title={dName ?? t('business.titleFallback')} />
        <FavoriteButton
          business={{
            id: businessId,
            name: dName ?? '',
            type: dType ?? '',
            logo_url: dLogo,
            description: dDesc ?? null,
          }}
        />
      </Appbar.Header>

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text variant="bodyMedium" style={{ color: theme.colors.error }}>
            {error.message}
          </Text>
        </View>
      ) : (
        <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
          {/* Header (identity — always visible) */}
          <View style={styles.header}>
            {/* A cold deep link to an unentitled business has no name from
                either source — there are no route params and business_public()
                returns no row for it (0120/0126). Show a neutral storefront and
                no headline rather than a blank initials chip over an empty
                line; the appbar's "Business" then reads as the whole answer. */}
            {dLogo ? (
              <Avatar.Image size={72} source={{ uri: dLogo }} />
            ) : dName ? (
              <Avatar.Text size={72} label={dName.slice(0, 2).toUpperCase()} />
            ) : (
              <Avatar.Icon size={72} icon="storefront-outline" />
            )}
            {dName ? (
              <Text variant="headlineSmall" style={styles.bizName}>
                {dName}
              </Text>
            ) : null}
            {/* Overall rating (business_public) — only once there are reviews. */}
            {pub && pub.review_count > 0 ? (
              <View style={styles.ratingRow}>
                <Stars value={pub.avg_rating ?? 0} size={16} />
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  {(pub.avg_rating ?? 0).toFixed(1)} ({pub.review_count})
                </Text>
              </View>
            ) : null}
            {dType ? (
              <Chip compact icon="storefront-outline" style={styles.typeChip}>
                {typeLabel(dType)}
              </Chip>
            ) : null}
            {dDesc ? (
              <Text
                variant="bodyMedium"
                style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center', marginTop: 8 }}
              >
                {dDesc}
              </Text>
            ) : null}
          </View>

          {canBook ? (
            <View style={styles.ctaRow}>
              <Button mode="contained" icon="calendar-plus" style={styles.ctaButton} onPress={() => goBook()}>
                {t('business.bookAppointment')}
              </Button>
              {canWalkIn ? (
                <Button mode="outlined" icon="walk" style={styles.ctaButton} onPress={goWalkIn}>
                  {t('business.walkInNow')}
                </Button>
              ) : null}
            </View>
          ) : (
            <Card style={styles.cta} mode="outlined">
              <Card.Content style={styles.noticeRow}>
                <Icon source="calendar-remove" size={22} color={theme.colors.onSurfaceVariant} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text variant="titleSmall" style={{ fontWeight: '700' }}>
                    {t('business.notTakingBookings')}
                  </Text>
                  <Text
                    variant="bodySmall"
                    style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}
                  >
                    {t('business.notTakingBookingsBody', { name: dName ?? t('business.thisBusiness') })}
                  </Text>
                </View>
              </Card.Content>
            </Card>
          )}

          {/* Service menu (OUTSIDE the tabs — the primary booking path) */}
          <View style={styles.sectionHead}>
            <Icon source="format-list-bulleted" size={18} color={theme.colors.primary} />
            <Text variant="titleMedium" style={{ fontWeight: '700' }}>
              {t('business.services')}
            </Text>
          </View>

          {grouped.length === 0 ? (
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}>
              {t('business.noServices')}
            </Text>
          ) : (
            grouped.map(([category, items]) => (
              <Card key={category} style={styles.section} mode="outlined">
                <Card.Content style={{ paddingHorizontal: 0, paddingVertical: 4 }}>
                  <Text variant="labelLarge" style={styles.categoryLabel}>
                    {category === OTHER_CATEGORY ? t('business.otherCategory') : categoryLabel(category)}
                  </Text>
                  <Divider />
                  {items.map((s, i) => (
                    <View key={s.id}>
                      {i > 0 ? <Divider style={{ opacity: 0.4 }} /> : null}
                      <TouchableRipple
                        onPress={canBook ? () => goBook(s.id) : undefined}
                        disabled={!canBook}
                      >
                        <View style={styles.serviceRow}>
                          <View style={{ flex: 1, paddingRight: 12 }}>
                            <Text variant="bodyLarge" style={{ fontWeight: '600' }}>
                              {s.name}
                            </Text>
                            {s.description ? (
                              <Text
                                variant="bodySmall"
                                numberOfLines={2}
                                style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}
                              >
                                {s.description}
                              </Text>
                            ) : null}
                            <Text
                              variant="labelMedium"
                              style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}
                            >
                              {f.duration(s.duration)}
                            </Text>
                          </View>
                          <View style={styles.priceCol}>
                            <Text variant="titleMedium" style={{ fontWeight: '700' }}>
                              {f.price(s.price)}
                            </Text>
                            {canBook ? (
                              <Icon source="chevron-right" size={20} color={theme.colors.onSurfaceVariant} />
                            ) : null}
                          </View>
                        </View>
                      </TouchableRipple>
                    </View>
                  ))}
                </Card.Content>
              </Card>
            ))
          )}

          {/* Products (0247) — browse-only, bought in the shop. Hidden when the
              shop has none (or the read failed). */}
          {products.length > 0 ? (
            <>
              <View style={styles.sectionHead}>
                <Icon source="shopping-outline" size={18} color={theme.colors.primary} />
                <Text variant="titleMedium" style={{ fontWeight: '700' }}>
                  {t('shop.products')}
                </Text>
              </View>
              {products.map((p) => (
                <View key={p.id} style={styles.productItem}>
                  <ProductCard product={p} onPress={() => setOpenProduct(p)} />
                </View>
              ))}
            </>
          ) : null}

          {/* ---------------------------------------------------------- TABS */}
          <Divider style={{ marginTop: 24 }} />
          <View style={styles.tabBar}>
            <SegmentedButtons
              value={tab}
              onValueChange={(v) => setTab(v as Tab)}
              density="small"
              buttons={[
                { value: 'profile', label: t('business.tabs.profile'), icon: 'storefront-outline' },
                { value: 'reviews', label: t('business.tabs.reviews'), icon: 'star-outline' },
                ...(hasDeals
                  ? [{ value: 'deals', label: t('business.tabs.deals'), icon: 'tag-outline' }]
                  : []),
              ]}
            />
          </View>

          {/* -------------------------------------------------- PROFILE TAB */}
          {tab === 'profile' ? (
            <>
              {/* Locations + contact info */}
              {locations.length > 0 ? (
                <Card style={styles.section} mode="outlined">
                  <Card.Content>
                    <View style={styles.sectionHeadInline}>
                      <Icon source="map-marker-outline" size={18} color={theme.colors.primary} />
                      <Text variant="titleSmall">
                        {t('business.locations', { count: locations.length })}
                      </Text>
                    </View>
                    {locations.map((l, i) => {
                      const address = [l.street, l.city, [l.state, l.zip].filter(Boolean).join(' ')]
                        .map((s) => s?.trim())
                        .filter(Boolean)
                        .join(', ');
                      return (
                        <View key={l.id} style={{ marginTop: i === 0 ? 6 : 12 }}>
                          <Text variant="bodyMedium" style={{ fontWeight: '600' }}>
                            {l.name}
                          </Text>
                          {address ? (
                            <View style={styles.contactLine}>
                              <Icon source="map-marker" size={14} color={theme.colors.onSurfaceVariant} />
                              <Text
                                variant="bodySmall"
                                style={[styles.contactText, { color: theme.colors.onSurfaceVariant }]}
                              >
                                {address}
                              </Text>
                            </View>
                          ) : null}
                          {l.phone_number ? (
                            <View style={styles.contactLine}>
                              <Icon source="phone" size={14} color={theme.colors.onSurfaceVariant} />
                              <Text
                                variant="bodySmall"
                                style={[styles.contactText, { color: theme.colors.onSurfaceVariant }]}
                              >
                                {l.phone_number}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                    {website && websiteLink ? (
                      <Pressable
                        onPress={() => Linking.openURL(websiteLink).catch(() => {})}
                        accessibilityRole="link"
                        accessibilityLabel={t('business.openWebsite', { website })}
                        hitSlop={8}
                        style={[styles.contactLine, styles.websiteLine]}
                      >
                        <Icon source="web" size={14} color={theme.colors.primary} />
                        <Text
                          variant="bodySmall"
                          numberOfLines={2}
                          style={[styles.contactText, styles.websiteText, { color: theme.colors.primary }]}
                        >
                          {website}
                        </Text>
                      </Pressable>
                    ) : null}
                  </Card.Content>
                </Card>
              ) : (
                <Text variant="bodyMedium" style={[styles.tabEmpty, { color: theme.colors.onSurfaceVariant }]}>
                  {t('business.noLocations')}
                </Text>
              )}

              {/* Team — meet the providers (tap for profile + reviews) */}
              {providers.length > 0 ? (
                <>
                  <View style={styles.sectionHead}>
                    <Icon source="account-group-outline" size={18} color={theme.colors.primary} />
                    <Text variant="titleMedium" style={{ fontWeight: '700' }}>
                      {t('business.team')}
                    </Text>
                  </View>
                  <Card style={{ marginTop: 8 }} mode="outlined">
                    <Card.Content style={{ paddingHorizontal: 0, paddingVertical: 4 }}>
                      {providers.map((p, i) => (
                        <View key={p.id}>
                          {i > 0 ? <Divider style={{ opacity: 0.4 }} /> : null}
                          <BarberRow businessId={businessId} provider={p} />
                        </View>
                      ))}
                    </Card.Content>
                  </Card>
                </>
              ) : null}

              {/* Recent work — newest portfolio photos; a tile opens its barber */}
              {recentWork.length > 0 ? (
                <>
                  <View style={styles.sectionHead}>
                    <Icon source="image-multiple-outline" size={18} color={theme.colors.primary} />
                    <Text variant="titleMedium" style={{ fontWeight: '700' }}>
                      {t('portfolio.recentWork')}
                    </Text>
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.workStrip}
                  >
                    {recentWork.map((w) => (
                      <Pressable
                        key={w.id}
                        style={styles.workTile}
                        accessibilityRole="button"
                        accessibilityLabel={t('portfolio.workBy', { name: w.provider_name })}
                        onPress={() =>
                          router.push({
                            pathname: '/(app)/provider/[userId]',
                            params: { userId: w.user_id, businessId, name: w.provider_name },
                          })
                        }
                      >
                        <View style={[styles.workImgWrap, { backgroundColor: theme.colors.surfaceVariant }]}>
                          <Image
                            source={{ uri: portfolioImageUrl(w.storage_path)! }}
                            style={styles.workImg}
                            resizeMode="cover"
                          />
                        </View>
                        <Text variant="labelMedium" numberOfLines={1} style={styles.workName}>
                          {w.provider_name}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </>
              ) : null}

              {/* Cancellation policy */}
              {info?.policy && hasPolicy(info.policy) ? (
                <Card style={styles.section} mode="outlined">
                  <Card.Content>
                    <View style={styles.sectionHeadInline}>
                      <Icon source="information-outline" size={16} color={theme.colors.primary} />
                      <Text variant="labelLarge">{t('business.policy.title')}</Text>
                    </View>
                    {info.policy.cancellation_window_hours ? (
                      <Text variant="bodySmall" style={styles.policyLine}>
                        {t('business.policy.window', { count: info.policy.cancellation_window_hours })}
                      </Text>
                    ) : null}
                    {info.policy.no_show_fee > 0 ? (
                      <Text variant="bodySmall" style={styles.policyLine}>
                        {t('business.policy.noShowFee', { amount: f.price(info.policy.no_show_fee) })}
                      </Text>
                    ) : null}
                    {info.policy.late_cancel_fee > 0 ? (
                      <Text variant="bodySmall" style={styles.policyLine}>
                        {t('business.policy.lateCancelFee', {
                          amount: f.price(info.policy.late_cancel_fee),
                        })}
                      </Text>
                    ) : null}
                    {info.policy.cancellation_policy ? (
                      <Text variant="bodySmall" style={styles.policyLine}>
                        {info.policy.cancellation_policy}
                      </Text>
                    ) : null}
                  </Card.Content>
                </Card>
              ) : null}
            </>
          ) : null}

          {/* -------------------------------------------------- REVIEWS TAB */}
          {tab === 'reviews' ? (
            <>
              {/* Filter: location-wide ("All") or by team member */}
              {providers.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.reviewFilter}
                >
                  <Chip
                    selected={reviewMember === null}
                    showSelectedOverlay
                    onPress={() => setReviewMember(null)}
                    style={styles.filterChip}
                  >
                    {t('reviews.all')}
                  </Chip>
                  {providers.map((p) => (
                    <Chip
                      key={p.id}
                      selected={reviewMember === p.id}
                      showSelectedOverlay
                      onPress={() => setReviewMember(p.id)}
                      style={styles.filterChip}
                    >
                      {p.name}
                    </Chip>
                  ))}
                </ScrollView>
              ) : null}

              {reviewsLoading ? (
                <View style={{ paddingVertical: 24 }}>
                  <ActivityIndicator />
                </View>
              ) : shownReviews.length === 0 ? (
                <Text variant="bodyMedium" style={[styles.tabEmpty, { color: theme.colors.onSurfaceVariant }]}>
                  {reviewMember ? t('reviews.emptyMember') : t('reviews.emptyAll')}
                </Text>
              ) : (
                shownReviews.map((r) => (
                  <ReviewCard key={r.id} review={r} showMember={reviewMember === null} />
                ))
              )}
            </>
          ) : null}

          {/* ---------------------------------------------------- DEALS TAB */}
          {tab === 'deals' && loyalty?.is_active ? (
            <Card style={styles.section} mode="contained">
              <Card.Content>
                <View style={styles.sectionHeadInline}>
                  <Icon source="gift-outline" size={18} color={theme.colors.primary} />
                  <Text variant="titleSmall" style={{ fontWeight: '700' }}>
                    {t('business.loyalty.title')}
                  </Text>
                </View>
                <Text variant="bodyMedium" style={{ marginTop: 6 }}>
                  {t('business.loyalty.earn', { percent: loyalty.reward_percent, count: loyalty.reward_every })}
                </Text>
                {loyalty.description ? (
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}>
                    {loyalty.description}
                  </Text>
                ) : null}
                {myLoyalty ? (
                  <View style={{ marginTop: 12 }}>
                    <PunchCard
                      filled={punchFilled}
                      total={myLoyalty.reward_every}
                      label={
                        cardComplete
                          ? t('business.loyalty.cardComplete')
                          : t('business.loyalty.progress', { filled: loyaltyToNext, total: myLoyalty.reward_every })
                      }
                    />
                    {loyaltyAvailable > 0 ? (
                      <Text variant="bodyMedium" style={{ fontWeight: '700', marginTop: 8 }}>
                        {t('business.loyalty.rewardsReady', { count: loyaltyAvailable })}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                {/* Quick link straight into picking a date & time. */}
                {canBook ? (
                  <Button
                    mode="contained-tonal"
                    icon="calendar-plus"
                    style={{ marginTop: 14 }}
                    onPress={() => goBook()}
                  >
                    {t('business.loyalty.bookVisit')}
                  </Button>
                ) : null}
              </Card.Content>
            </Card>
          ) : null}

          {canBook ? (
            <Button mode="contained" icon="calendar-plus" style={styles.ctaBottom} onPress={() => goBook()}>
              {t('business.bookAppointment')}
            </Button>
          ) : null}
        </ScrollView>
      )}

      <ProductSheet product={openProduct} shopName={dName} onDismiss={() => setOpenProduct(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  productItem: { marginTop: 8 },
  noticeRow: { flexDirection: 'row', alignItems: 'flex-start' },
  scroll: { padding: 16, paddingBottom: 32 },
  header: { alignItems: 'center', paddingVertical: 8 },
  // Full width (alignSelf 'stretch'): a bold centred line sized to its own
  // words lost its last word on Android (see pay/[requestId].tsx).
  bizName: { alignSelf: 'stretch', fontWeight: '700', marginTop: 12, textAlign: 'center' },
  typeChip: { marginTop: 8 },
  cta: { marginTop: 20 },
  // Book + Walk in side by side when both fit; the second wraps under the
  // first on a narrow phone or a long translation.
  ctaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 20 },
  ctaButton: { flexGrow: 1 },
  ctaBottom: { marginTop: 24 },
  section: { marginTop: 16 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 24 },
  sectionHeadInline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tabBar: { marginTop: 16 },
  tabEmpty: { marginTop: 16 },
  categoryLabel: { paddingHorizontal: 16, paddingVertical: 8 },
  serviceRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  barberRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  barberRating: { flexDirection: 'row', alignItems: 'center', marginTop: 3 },
  workStrip: { gap: 10, paddingTop: 8, paddingRight: 8 },
  workTile: { width: 124 },
  workImgWrap: { width: 124, height: 124, borderRadius: 10, overflow: 'hidden' },
  workImg: { width: '100%', height: '100%' },
  workName: { marginTop: 6 },
  priceCol: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  policyLine: { marginTop: 4 },
  contactLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  contactText: { flex: 1 },
  websiteLine: { marginTop: 12 },
  websiteText: { textDecorationLine: 'underline' },
  reviewHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reviewFilter: { gap: 8, paddingVertical: 12, paddingRight: 8 },
  filterChip: { marginRight: 0 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
});

export default withScreenErrorBoundary(BusinessProfileScreen);
