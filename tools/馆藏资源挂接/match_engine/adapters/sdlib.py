"""山东省古籍数字资源平台（guji.sdlib.cn；汉籍合璧站 Excel 转存，2026-12-04）。
著录体例同国图（题名「[乾隆]亳州志：十六卷」，责任者「(清) 華度 修」，版本「清乾隆五年(1740)刻本」）；
记录号＝平台详情 ID；url＝平台详情页；平台均为数字化影像（站名即「数字资源平台」），逐册目录另存 sdlib/册目.jsonl 不参与匹配。"""
import glob
import json
import os

SOURCE = 'sdlib'


def load(data_root):
    out = []
    for f in sorted(glob.glob(os.path.join(data_root, 'sdlib', 'part-*.json'))):
        for r in json.load(open(f, encoding='utf-8')):
            ex = r.get('extra') or {}
            out.append(dict(source=SOURCE, source_record_id=r['source_record_id'], group_key='',
                            title_raw=(r.get('bookName') or '').strip(), author_raw=(r.get('author') or '').strip(),
                            version_raw=(r.get('version') or '').strip(), juan=None, class_raw=r.get('sort') or '',
                            url=r.get('url') or '', image_url='', has_image=True,
                            extra=dict(holding_id=r.get('holding_id') or '', holder=ex.get('收藏单位', ''),
                                       national_no=ex.get('国家珍贵古籍名录号', ''), census_no=ex.get('古籍普查编号', ''))))
    return out
