"""書格（www.shuge.org，古籍影像分享站；2026-12-04 云端按 robots 10 秒间隔抓 /view/ 资源页）。
记录号＝资源页 slug；url＝资源页；影像在各馆原站（页面「收藏来源」注明），书格页提供下载与导读，故 has_image=True。
非书籍（绘画／书法／摄影／碑拓／舆图）记录 extra.nonbook=True，仍参与匹配（Work 库里有这类条目时可挂）。"""
import glob
import json
import os

SOURCE = 'shuge'


def load(data_root):
    out = []
    for f in sorted(glob.glob(os.path.join(data_root, '书格', 'part-*.json'))):
        for r in json.load(open(f, encoding='utf-8')):
            ex = r.get('extra') or {}
            out.append(dict(source=SOURCE, source_record_id=r['source_record_id'], group_key='',
                            title_raw=(r.get('bookName') or '').strip(), author_raw=(r.get('author') or '').strip(),
                            version_raw=(r.get('version') or '').strip(), juan=None, class_raw=r.get('sort') or '',
                            url=r.get('url') or '', image_url='', has_image=True,
                            extra=dict(holding_id='', holder=ex.get('holder', ''), origin_urls=ex.get('origin_urls', []),
                                       nonbook=ex.get('nonbook', False))))
    return out
