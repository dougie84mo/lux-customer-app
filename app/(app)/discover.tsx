import { useState } from 'react';
import { FlatList, Keyboard, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Appbar,
  Avatar,
  Button,
  Card,
  Chip,
  Divider,
  Portal,
  Searchbar,
  Snackbar,
  Text,
  useTheme,
} from 'react-native-paper';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { withScreenErrorBoundary } from '@/components/ScreenErrorBoundary';
import { NotificationBell } from '@/components/NotificationBell';
import { FavoriteButton } from '@/components/FavoriteButton';
import { FormDialog, FormDialogActions, FormDialogScroll } from '@/components/form/FormDialog';
import {
  BookableBusiness,
  useBookableBusinesses,
  useServiceCategories,
} from '@/lib/booking';
import { useDeviceLocation } from '@/lib/location';
import {
  BUSINESS_TYPES,
  useBusinessTypeLabel,
  useServiceCategoryLabel,
} from '@/lib/businesses';
import { tMessage } from '@/lib/i18n';

const TYPE_OPTIONS = BUSINESS_TYPES;

// One section of the Filters dialog: its name with Select all / Clear beside
// it, then the choices as wrapping chips. A chosen chip is filled and ticked,
// the others are outlined, so a section of twenty choices is a few short rows.
function FilterSection({
  title,
  options,
  selected,
  label,
  onToggle,
  onSelectAll,
  onClear,
}: {
  title: string;
  options: readonly string[];
  selected: string[];
  label: (value: string) => string;
  onToggle: (value: string) => void;
  onSelectAll: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation('discover');
  return (
    <View>
      <View style={styles.sectionHeader}>
        <Text variant="titleMedium" style={styles.sectionTitle}>
          {title}
        </Text>
        <View style={styles.sectionHeaderActions}>
          <Button compact onPress={onSelectAll} disabled={selected.length === options.length}>
            {t('search.selectAll')}
          </Button>
          <Button compact onPress={onClear} disabled={selected.length === 0}>
            {t('search.clear')}
          </Button>
        </View>
      </View>
      <View style={styles.chips}>
        {options.map((value) => {
          const on = selected.includes(value);
          return (
            <Chip
              key={value}
              mode={on ? 'flat' : 'outlined'}
              compact
              selected={on}
              showSelectedCheck={false}
              icon={on ? 'check' : undefined}
              onPress={() => onToggle(value)}
            >
              {label(value)}
            </Chip>
          );
        })}
      </View>
    </View>
  );
}

function DiscoverScreen() {
  const theme = useTheme();
  const { t } = useTranslation(['discover', 'common']);
  const typeLabel = useBusinessTypeLabel();
  const categoryLabel = useServiceCategoryLabel();
  const [query, setQuery] = useState('');
  // Multi-select: empty array = no filter (standard search-filter semantics).
  const [typeFilter, setTypeFilter] = useState<string[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [nearMe, setNearMe] = useState(false);
  const { coords, loading: locLoading, error: locError, request: requestLocation, clear: clearLocation } =
    useDeviceLocation();
  const { data: categories } = useServiceCategories();
  const { data: businesses, isLoading, error } = useBookableBusinesses(
    query,
    typeFilter,
    categoryFilter,
    nearMe ? coords : null,
  );

  const toggleNearMe = async () => {
    if (nearMe) {
      setNearMe(false);
      clearLocation();
      return;
    }
    const c = await requestLocation();
    // On failure the hook sets `error`, which the Snackbar surfaces.
    setNearMe(!!c);
  };

  const allCategories = categories ?? [];
  const activeCount = typeFilter.length + categoryFilter.length;

  const toggle = (setter: (fn: (cur: string[]) => string[]) => void, value: string) =>
    setter((cur) => (cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value]));

  const resetFilters = () => {
    setTypeFilter([]);
    setCategoryFilter([]);
  };

  const renderItem = ({ item }: { item: BookableBusiness }) => (
    <Card
      style={styles.card}
      onPress={() =>
        router.push({
          pathname: '/(app)/business/[businessId]',
          params: {
            businessId: item.id,
            name: item.name,
            type: item.type,
            ...(item.logo_url ? { logo_url: item.logo_url } : {}),
            ...(item.description ? { description: item.description } : {}),
          },
        })
      }
    >
      <Card.Content style={styles.cardRow}>
        {item.logo_url ? (
          <Avatar.Image size={44} source={{ uri: item.logo_url }} />
        ) : (
          <Avatar.Text size={44} label={item.name.slice(0, 2).toUpperCase()} />
        )}
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text variant="titleSmall" style={{ fontWeight: '600' }} numberOfLines={1}>
            {item.name}
          </Text>
          <Text
            variant="bodySmall"
            numberOfLines={1}
            style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}
          >
            {item.description || typeLabel(item.type)}
          </Text>
          {typeof item.distance_km === 'number' ? (
            <Text variant="labelSmall" style={{ color: theme.colors.primary, marginTop: 2 }}>
              {item.distance_km < 1
                ? t('search.distanceMeters', { distance: Math.round(item.distance_km * 1000) })
                : t('search.distanceKm', { distance: item.distance_km.toFixed(1) })}
            </Text>
          ) : null}
        </View>
        <FavoriteButton
          business={{
            id: item.id,
            name: item.name,
            type: item.type,
            logo_url: item.logo_url ?? null,
            description: item.description ?? null,
          }}
        />
      </Card.Content>
    </Card>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Appbar.Header mode="small" elevated>
        <Appbar.Content title={t('common:tabs.book')} />
        <NotificationBell />
      </Appbar.Header>

      <View style={styles.searchWrap}>
        <Searchbar
          placeholder={t('search.placeholder')}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
        />
      </View>

      {/* Filter trigger row */}
      <View style={styles.filterRow}>
        <Button
          mode={activeCount > 0 ? 'contained-tonal' : 'outlined'}
          icon="tune-variant"
          onPress={() => {
            Keyboard.dismiss();
            setFiltersOpen(true);
          }}
        >
          {activeCount > 0 ? t('search.filtersCount', { count: activeCount }) : t('search.filters')}
        </Button>
        <Chip
          icon={nearMe ? 'map-marker' : 'map-marker-outline'}
          selected={nearMe}
          showSelectedOverlay
          onPress={toggleNearMe}
          disabled={locLoading}
        >
          {t('search.nearMe')}
        </Chip>
        {activeCount > 0 && (
          <Chip icon="filter-remove-outline" onPress={resetFilters}>
            {t('search.clear')}
          </Chip>
        )}
      </View>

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
        <FlatList
          data={businesses ?? []}
          keyExtractor={(b) => b.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.center}>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {query || activeCount > 0
                  ? t('search.emptyFiltered')
                  : t('search.empty')}
              </Text>
            </View>
          }
        />
      )}

      {/* Filters: a tall dialog. The title scrolls with the sections and
          Reset / Done are a narrow strip under them. */}
      <Portal>
        <FormDialog visible={filtersOpen} onDismiss={() => setFiltersOpen(false)} tall>
          <FormDialogScroll
            title={activeCount > 0 ? t('search.filtersCount', { count: activeCount }) : t('search.filters')}
            contentStyle={styles.filterContent}
          >
            <FilterSection
              title={t('search.businessType')}
              options={TYPE_OPTIONS}
              selected={typeFilter}
              label={typeLabel}
              onToggle={(type) => toggle(setTypeFilter, type)}
              onSelectAll={() => setTypeFilter([...TYPE_OPTIONS])}
              onClear={() => setTypeFilter([])}
            />
            {allCategories.length > 0 && (
              <>
                <Divider />
                <FilterSection
                  title={t('search.serviceCategory')}
                  options={allCategories}
                  selected={categoryFilter}
                  label={categoryLabel}
                  onToggle={(c) => toggle(setCategoryFilter, c)}
                  onSelectAll={() => setCategoryFilter([...allCategories])}
                  onClear={() => setCategoryFilter([])}
                />
              </>
            )}
          </FormDialogScroll>
          <FormDialogActions>
            <Button onPress={resetFilters} disabled={activeCount === 0}>
              {t('search.reset')}
            </Button>
            <Button mode="contained" onPress={() => setFiltersOpen(false)}>
              {t('common:actions.done')}
            </Button>
          </FormDialogActions>
        </FormDialog>
      </Portal>

      <Snackbar visible={!!locError} onDismiss={clearLocation} duration={4000}>
        {tMessage(locError) ?? ''}
      </Snackbar>
    </View>
  );
}

const styles = StyleSheet.create({
  searchWrap: { padding: 16, paddingBottom: 8 },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  list: { padding: 16, paddingTop: 8, gap: 8 },
  card: { marginBottom: 0 },
  cardRow: { flexDirection: 'row', alignItems: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  // Filters dialog
  // 16 at the sides, not the dialog's 24: one more chip fits on most rows.
  filterContent: { gap: 12, paddingHorizontal: 16 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontWeight: '700', flexShrink: 1 },
  // The text buttons carry their own side padding: pulled out so "Clear" ends
  // on the same edge as the chips.
  sectionHeaderActions: { flexDirection: 'row', alignItems: 'center', marginRight: -8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 4 },
});

export default withScreenErrorBoundary(DiscoverScreen);
