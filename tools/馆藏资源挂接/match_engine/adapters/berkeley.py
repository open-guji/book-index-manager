"""加州大学伯克利东亚图书馆中文善本（digicoll.lib.berkeley.edu；汉籍合璧站 Excel 转存，2026-12-04）。
MARC 880 中文题名带「[三百四十七卷]」「 ; 附考證.」等尾巴，责任者带「(China)」与末尾「刻.」；本适配器只做保守清理。
记录号＝站方记录 ID；影像全开放。"""
import glob
import json
import os
import re

SOURCE = 'berkeley'


def _title(t):
    t = re.sub(r'\s*\[[^\]]*[卷巻册冊]\]', '', t)     # [三百四十七卷]
    t = re.split(r'\s;\s', t)[0]
    t = re.sub(r'\s+[〇零一二三四五六七八九十百千\d]+[卷巻]\s*$', '', t)     # 帝京景物畧 八卷
    return t.strip().rstrip('./,;: ').strip()


def _author(a):
    segs = []
    for s in re.split(r'[;；]', a):
        s = re.sub(r'\([^)]*\)', '', s)
        s = re.sub(r'[A-Za-z0-9ÀÿĀ-ž.,\-]+', ' ', s)     # 去拼音、年代（jin shi 1622 / fl. 1615-1635）
        s = ' '.join(s.split())
        if s:
            segs.append(s)
    return ';'.join(segs)


def load(data_root):
    out = []
    for f in sorted(glob.glob(os.path.join(data_root, 'berkeley', 'part-*.json'))):
        for r in json.load(open(f, encoding='utf-8')):
            out.append(dict(source=SOURCE, source_record_id=r['source_record_id'], group_key='',
                            title_raw=_title(r.get('bookName') or ''), author_raw=_author(r.get('author') or ''),
                            version_raw=(r.get('version') or '').strip(), juan=None, class_raw='',
                            url=r.get('url') or '', image_url='', has_image=True,
                            extra=dict(holding_id='')))
    return out
