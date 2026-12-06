"""湖南图书馆古籍库（hnlib.ydzh.net；汉籍合璧站 Excel 转存，2026-12-04）。
著录体例同国图；记录号＝详情 ID；url＝平台详情页；平台为数字化古籍库（含册目与影像）。"""
import glob
import json
import os

SOURCE = 'hunan'


def load(data_root):
    out = []
    for f in sorted(glob.glob(os.path.join(data_root, 'hunan', 'part-*.json'))):
        for r in json.load(open(f, encoding='utf-8')):
            ex = r.get('extra') or {}
            out.append(dict(source=SOURCE, source_record_id=r['source_record_id'], group_key='',
                            title_raw=(r.get('bookName') or '').strip(), author_raw=(r.get('author') or '').strip(),
                            version_raw=(r.get('version') or '').strip(), juan=None, class_raw=r.get('sort') or '',
                            url=r.get('url') or '', image_url=r.get('image_url') or '', has_image=True,
                            extra=dict(holding_id=r.get('holding_id') or '', holder=ex.get('館藏', ''),
                                       call_number=r.get('holding_id') or '')))
    return out
