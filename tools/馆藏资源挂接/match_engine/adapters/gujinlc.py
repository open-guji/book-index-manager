"""中华古籍资源库新站 guji.nlc.cn（名录六批∪智慧化平台精校；汉籍合璧站转存，2026-12-04）。著录体例同国图；记录号＝站方资源 ID。"""
import glob
import json
import os

SOURCE = 'gujinlc'


def load(data_root):
    out = []
    for f in sorted(glob.glob(os.path.join(data_root, 'guji_nlc', 'part-*.json'))):
        for r in json.load(open(f, encoding='utf-8')):
            ex = r.get('extra') or {}
            out.append(dict(source=SOURCE, source_record_id=r['source_record_id'], group_key='',
                            title_raw=(r.get('bookName') or '').strip().replace('：', '：'), author_raw=(r.get('author') or '').strip(),
                            version_raw=(r.get('version') or '').strip(), juan=None, class_raw=r.get('sort') or '',
                            url=r.get('url') or '', image_url='', has_image=True,
                            extra=dict(holder=ex.get('收藏单位', ''), batch=ex.get('名录批次', ''))))
    return out
