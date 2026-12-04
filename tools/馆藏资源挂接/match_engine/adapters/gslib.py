"""甘肃省图书馆古籍普查著录（zszy.gslib.com.cn 公开接口，2026-12-04 抓取；library_data/gslib_census/）。
著录体例同国图（题名带卷数后缀「…不分卷」、版本＝年代＋刻抄别）；记录号＝站方 id；url＝/toCensusBook/<id> 书目页。
普查著录本身不带影像（站内数字资源另有 /api/…/book 库，654 部有影像，不在本表）→ has_image=False，挂 Book 层 catalog。"""
import glob
import json
import os

SOURCE = 'gslib'


def load(data_root):
    out = []
    for f in sorted(glob.glob(os.path.join(data_root, 'gslib_census', 'part-*.json'))):
        for r in json.load(open(f, encoding='utf-8')):
            ex = r.get('extra') or {}
            out.append(dict(source=SOURCE, source_record_id=r['source_record_id'], group_key='',
                            title_raw=(r.get('bookName') or '').strip(), author_raw=(r.get('author') or '').strip().replace('（', '(').replace('）', ')'),
                            version_raw=((r.get('period') or '').replace(' ', '') + (r.get('edition') or '')).strip(), juan=None, class_raw=r.get('sort') or '',
                            url=r.get('url') or '', image_url='', has_image=False,
                            extra=dict(holding_id=r.get('holding_id') or '', holder='甘肃省图书馆',
                                       census_no=ex.get('censusNumber', ''), rarity=ex.get('rarityLevel', ''))))
    return out
