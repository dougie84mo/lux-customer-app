import { Dimensions } from 'react-native';

// Max height for a Paper <Modal> sheet, in points.
//
// Never give a sheet a percentage (`maxHeight: '85%'`). On iOS, Paper's
// Surface puts that style on an inner layer whose parent has no height of its
// own, so the percentage resolves against the sheet itself: the sheet is laid
// out, then squeezed to 85% of its own height. Anything that can shrink inside
// it (a ScrollView or FlatList) gives up the missing 15%, and the last row of
// the sheet (usually its buttons) is scrolled out of sight. Found on the
// 2026-11-23 test run: "Add time off" showed no Cancel / Add (business app).
// Here it cut the Reschedule sheet's day chips down to the month (2026-12-16).
//
// The app is portrait-only (app.json), so the window height read once is fine.
export function sheetMaxHeight(fraction = 0.85): number {
  return Math.round(Dimensions.get('window').height * fraction);
}
