/**
 * 子入口 `book-index-ui/common`：跨页面共用：i18n（含繁简）、主题、反馈组件、书目链接、通用小部件。
 * 与根入口导出同名同义；新代码请从子入口 import，页面只带自己用到的模块。
 */
export { BidUrlProvider, useBidUrl } from './core/bid-url';
export type { BidUrlBuilder, BidUrlProviderProps } from './core/bid-url';
export { FeedbackDialog } from './components/FeedbackDialog';
export type { FeedbackDialogProps, FeedbackData, FeedbackType } from './components/FeedbackDialog';
export { FeedbackButton, FEEDBACK_FAB_OFFSET_VAR } from './components/FeedbackButton';
export type { FeedbackButtonProps } from './components/FeedbackButton';
export { FeedbackForm } from './components/FeedbackForm';
export type { FeedbackFormProps } from './components/FeedbackForm';
export { FeedbackList } from './components/FeedbackList';
export type { FeedbackListProps, FeedbackItem } from './components/FeedbackList';
export { FeedbackTab } from './components/FeedbackTab';
export type { FeedbackTabProps } from './components/FeedbackTab';
export { LocaleProvider } from './i18n/provider';
export type { LocaleProviderProps } from './i18n/provider';
export {
    useT, useConvert, useI18n, getT, getMessages, formatTemplate, LocaleContext,
    findTraditionalChars, COMMON_TRADITIONAL_CHARS, TRADITIONAL_ALLOWLIST,
    VARIANT_CHARS, VARIANT_SUPPLEMENT, normalizeVariants,
} from './i18n';
export type { Locale, FutureLocale, LocaleMessages, LocaleContextValue, I18n, MessageKey, TFunction, TraditionalHit } from './i18n';
export { Section } from './components/common/Section';
export { FormInput } from './components/common/FormInput';
export { FormTextArea } from './components/common/FormTextArea';
export { Badge } from './components/common/Badge';
export { LocaleToggle } from './components/LocaleToggle';
export { ThemeToggle } from './components/ThemeToggle';
export type { ThemeToggleProps } from './components/ThemeToggle';
export {
    THEMES, DEFAULT_THEME, THEME_STORAGE_KEY, THEME_INIT_SCRIPT,
    isThemeName, normalizeTheme, readStoredTheme, storeTheme, applyTheme, currentTheme,
    LAYOUTS, DEFAULT_LAYOUT, LAYOUT_STORAGE_KEY, isLayoutName, normalizeLayout, readStoredLayout, storeLayout, applyLayout, currentLayout,
} from './theme';
export type { ThemeName, LayoutName } from './theme';
export type { LocaleToggleProps } from './components/LocaleToggle';
export { RepoSourceLink } from './components/common/RepoSourceLink';
export type { RepoSourceLinkProps } from './components/common/RepoSourceLink';
