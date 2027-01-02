import {
    getHeaderCloseButton,
    getHeaderTextButton,
    HeaderActionButton,
    Modal,
} from '../modals'
import {
    ActionSheet,
    AlertModal,
    BottomSheet,
    BottomSheetTitleHeader,
    ContextMenu,
} from '../overlays'
import { NavigatorHeader } from '../pages'
import {
    AlertActionButton,
    Button,
    FloatingActionButton,
    IconButton,
    ImageButton,
} from './buttons'
import { Slider, TextArea, TextField, TextInput } from './inputs'
import { Card, LayerScope, Stack } from './layout'
import {
    createStyles,
    SegmentedControl,
    SegmentedControlPages,
    Tabs,
    useSegmentedControlState,
    useTooltip,
} from './misc'
import {
    Checkbox,
    TableCheckboxRow,
    TableRadioGroup,
    TableRadioRow,
    TableRow,
    TableRowGroup,
    TableSwitchRow,
} from './table'
import { Text, TextStyleSheet } from './text'

/**
 * Discord's design system: the parts that pages of Duskcord and of plugins are made of. In the other client they
 * come from Discord's code. These are the same parts by name, drawn with Phoenix's views.
 */
export const Design = {
    createStyles,
    getHeaderCloseButton,
    getHeaderTextButton,
    useSegmentedControlState,
    useTooltip,

    TextStyleSheet,

    ActionSheet,
    ActionSheetRow: TableRow,
    ActionSheetRowIcon: TableRow.Icon,
    ActionSheetRowGroup: TableRowGroup,
    ActionSheetSwitchRow: TableSwitchRow,
    BottomSheet,
    BottomSheetTitleHeader,
    AlertActionButton,
    AlertModal,
    Button,
    Card,
    Checkbox,
    ContextMenu,
    FloatingActionButton,
    HeaderActionButton,
    IconButton,
    ImageButton,
    LayerScope,
    Modal,
    NavigatorHeader,
    SegmentedControl,
    SegmentedControlPages,
    Stack,
    Slider,
    TableCheckboxRow,
    TableRadioGroup,
    TableRadioRow,
    TableRow,
    TableRowArrow: TableRow.Arrow,
    TableRowIcon: TableRow.Icon,
    TableRowGroup,
    TableRowTrailingText: TableRow.TrailingText,
    TableSwitchRow,
    Tabs,
    Text,
    TextArea,
    TextField,
    TextInput,
}
