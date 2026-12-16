/**
 * 朝代标签：显示名归一与先后排序。
 * 数据里的朝代取值五花八门（「趙宋」「中華民國」「北宋」…），读者看到「趙宋」会不知所指，
 * 所以显示前先归一；排序只用于著录时间轴，查不到的返回 undefined，调用方放到末尾。
 */

/** 显示别名：数据取值 → 读者通用称呼 */
const DISPLAY_ALIAS: Record<string, string> = {
    '趙宋': '宋',
    '赵宋': '宋',
};

export function displayDynasty(label: string): string {
    return DISPLAY_ALIAS[label] ?? label;
}

/** 朝代起始年（公元，负为前）。同起始年的并列，保持原有次序 */
const DYNASTY_START: Record<string, number> = {
    '秦': -221, '漢': -202, '西漢': -202, '東漢': 25,
    '三國': 220, '三國魏': 220, '三國蜀': 221, '三國吳': 222,
    '晉': 265, '西晉': 265, '東晉': 317,
    '北魏': 386, '南朝宋': 420, '劉宋': 420, '南朝齊': 479, '南朝梁': 502, '南朝陳': 557,
    '東魏': 534, '西魏': 535, '北齊': 550, '北周': 557,
    '隋': 581, '唐': 618, '五代': 907, '遼': 916,
    '北宋': 960, '宋': 960, '金': 1115, '南宋': 1127,
    '元': 1271, '明': 1368, '清': 1636,
    '中華民國': 1912, '民國': 1912, '中華人民共和國': 1949,
};

export function dynastyStart(label: string): number | undefined {
    return DYNASTY_START[displayDynasty(label)] ?? DYNASTY_START[label];
}
