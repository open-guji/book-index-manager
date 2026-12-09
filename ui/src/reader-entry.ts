/**
 * 子入口 `book-index-ui/reader`：阅读器：TextReader、插件接口、Reader 外壳、正文实体标注、全文表格渲染。
 * 与根入口导出同名同义；新代码请从子入口 import，页面只带自己用到的模块。
 */
export { TextReader, isDuiduChapter } from './components/TextReader';
export type { TextReaderProps, TextLocation, TextLocationCause, ReaderInitialChapter } from './components/TextReader';
export * from './components/Reader';
export * from './components/EntityText';
export { GujiTable, renderFullTextBody } from './components/detail/GujiTable';
