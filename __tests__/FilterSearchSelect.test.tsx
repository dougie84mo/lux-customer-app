import { useState } from 'react';
import { TextInput as NativeTextInput } from 'react-native';
import { PaperProvider } from 'react-native-paper';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { FilterSearchSelect } from '@/components/FilterSearchSelect';

// The arrow in the search box sits inside Paper's TextInput. By default Paper
// puts the cursor back in the box when one of its icons is pressed while the
// box has no cursor, and the box opens its list when it gets the cursor. So
// after the keyboard was hidden, "Close the list" closed it and the box
// reopened it at once (Doug on the S23, 12/29).
const OPTIONS = [
  { id: 'a', label: 'Lord is JC' },
  { id: 'b', label: 'Test Biz' },
];

function Harness({ startOpen }: { startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  return (
    <PaperProvider>
      <FilterSearchSelect
        title="Business"
        placeholder="Search businesses"
        allLabel="Showing all 2 businesses"
        options={OPTIONS}
        picked={picked}
        onChange={setPicked}
        open={open}
        onOpenChange={setOpen}
      />
    </PaperProvider>
  );
}

describe('FilterSearchSelect arrow, box without the cursor', () => {
  let focus: jest.SpyInstance;
  beforeEach(() => {
    focus = jest.spyOn(NativeTextInput.prototype as { focus: () => void }, 'focus');
  });
  afterEach(() => focus.mockRestore());

  it('closing the list does not put the cursor back in the box', () => {
    render(<Harness startOpen />);
    expect(screen.getByText('Lord is JC')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Close the list'));
    expect(focus).not.toHaveBeenCalled();
    expect(screen.queryByText('Lord is JC')).toBeNull();
  });

  it('opening the list puts the cursor in the box, as a tap on the box does', () => {
    render(<Harness startOpen={false} />);
    fireEvent.press(screen.getByLabelText('Show the list'));
    expect(focus).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Lord is JC')).toBeTruthy();
  });
});
