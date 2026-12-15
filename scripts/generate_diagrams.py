"""Writes docs/diagrams/architecture.drawio (9 pages). Run: python scripts/generate_diagrams.py
Export: draw.io -x -f png -p <page, from 1> -o docs/diagrams/<n>.png docs/diagrams/architecture.drawio
"""

import pathlib
from xml.sax.saxutils import escape

OUT = pathlib.Path(__file__).resolve().parent.parent / "docs" / "diagrams" / "architecture.drawio"

# One color meaning on every page
OURS = "#1971C2"  # built in this repo
EXT = "#E8590C"  # outside systems and people's tools
DATA = "#2B8A3E"  # data stores, queues, caches
INFRA = "#495057"  # hosting, CI, network
RED = "#C92A2A"  # failure path
GREY = "#868E96"
FILL = {OURS: "#E7F5FF", EXT: "#FFF4E6", DATA: "#EBFBEE", INFRA: "#F1F3F5", RED: "#FFF5F5"}

# AWS architecture icon colors (official categories)
AWS_COMPUTE = "#ED7100"
AWS_DB = "#C925D1"
AWS_STORAGE = "#7AA116"
AWS_NET = "#8C4FFF"
AWS_SEC = "#DD344C"
AWS_MGMT = "#E7157B"
AWS_APP = "#E7157B"


class Page:
    def __init__(self, key, name, w=1500, h=900):
        self.key, self.name, self.w, self.h = key, name, w, h
        self.cells, self.n = [], 1

    def id(self):
        self.n += 1
        return f"{self.key}{self.n}"

    def add(self, style, value="", x=0, y=0, w=120, h=60, parent="1", edge=False, src=None, tgt=None, points=None):
        cid = self.id()
        a = f'id="{cid}" value="{escape(value, {chr(34): "&quot;"})}" style="{style}" parent="{parent}"'
        if edge:
            a += ' edge="1"' + (f' source="{src}"' if src else "") + (f' target="{tgt}"' if tgt else "")
            pts = ""
            if points:
                pts = '<Array as="points">' + "".join(f'<mxPoint x="{px}" y="{py}"/>' for px, py in points) + "</Array>"
            geo = f'<mxGeometry relative="1" as="geometry">{pts}</mxGeometry>'
        else:
            a += ' vertex="1"'
            geo = f'<mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/>'
        self.cells.append(f"<mxCell {a}>{geo}</mxCell>")
        return cid

    def title(self, text, sub=""):
        self.add("text;html=1;fontSize=20;fontStyle=1;align=left;verticalAlign=middle;", text, 40, 16, 1000, 32)
        if sub:
            self.add("text;html=1;fontSize=12;fontColor=#495057;align=left;verticalAlign=middle;", sub, 40, 46, 1300, 22)

    def box(self, label, x, y, w, h, color, bold=False, size=12):
        return self.add(
            f"rounded=1;arcSize=8;html=1;whiteSpace=wrap;fillColor={FILL.get(color, '#FFFFFF')};strokeColor={color};"
            f"strokeWidth=1.5;fontSize={size};{'fontStyle=1;' if bold else ''}",
            label, x, y, w, h,
        )

    def db(self, label, x, y, w=120, h=74, color=DATA):
        return self.add(
            f"shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=10;html=1;whiteSpace=wrap;fillColor={FILL[color]};"
            f"strokeColor={color};strokeWidth=1.5;fontSize=11;",
            label, x, y, w, h,
        )

    def queue(self, label, x, y, w=150, h=48):
        return self.add(
            f"shape=mxgraph.basic.layered_rect;dx=8;html=1;whiteSpace=wrap;fillColor={FILL[DATA]};strokeColor={DATA};"
            "strokeWidth=1.5;fontSize=11;",
            label, x, y, w, h,
        )

    def redis(self, label, x, y, size=54):
        # Official Redis logo shape from the draw.io "mscae" / "cisco" set is not stable; use the AWS ElastiCache icon.
        return self.aws("elasticache_for_redis", label, x, y, AWS_DB, size)

    def group(self, label, x, y, w, h, color, dashed=True):
        return self.add(
            f"rounded=1;arcSize=3;html=1;fillColor=none;{'dashed=1;' if dashed else ''}strokeColor={color};strokeWidth=2;"
            f"verticalAlign=top;align=left;spacingLeft=10;spacingTop=4;fontStyle=1;fontColor={color};fontSize=12;",
            label, x, y, w, h,
        )

    def aws_group(self, kind, label, x, y, w, h, stroke, dashed=False):
        icons = {"cloud": "group_aws_cloud_alt", "region": "group_region", "vpc": "group_vpc2",
                 "public": "group_security_group", "private": "group_security_group", "az": None}
        icon = icons.get(kind)
        style = (
            f"points=[];outlineConnect=0;html=1;whiteSpace=wrap;fontSize=12;fontStyle=1;container=1;collapsible=0;"
            f"recursiveResize=0;shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.{icon};strokeColor={stroke};fillColor=none;"
            f"verticalAlign=top;align=left;spacingLeft=30;fontColor={stroke};{'dashed=1;' if dashed else 'dashed=0;'}"
            if icon else
            f"rounded=0;html=1;fillColor=none;dashed=1;strokeColor={stroke};verticalAlign=top;align=center;fontColor={stroke};fontSize=12;fontStyle=1;"
        )
        return self.add(style, label, x, y, w, h)

    def aws(self, res, label, x, y, color, size=54):
        return self.add(
            f"sketch=0;outlineConnect=0;fontColor=#232F3E;gradientColor=none;fillColor={color};strokeColor=#ffffff;dashed=0;"
            f"verticalLabelPosition=bottom;verticalAlign=top;align=center;html=1;fontSize=11;fontStyle=0;aspect=fixed;"
            f"shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.{res};labelBackgroundColor=#FFFFFF;",
            label, x, y, size, size,
        )

    def person(self, label, x, y):
        return self.add(
            "shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;fontSize=12;"
            "strokeColor=#343A40;fillColor=#FFFFFF;",
            label, x, y, 30, 56,
        )

    def arrow(self, s, t, label="", color=GREY, dashed=False, points=None, both=False):
        return self.add(
            f"edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor={color};strokeWidth=1.5;"
            f"fontSize=10;labelBackgroundColor=#FFFFFF;{'dashed=1;' if dashed else ''}{'startArrow=block;startFill=1;' if both else ''}",
            label, edge=True, src=s, tgt=t, points=points,
        )

    def line(self, s, t, label=""):
        return self.add(f"endArrow=none;html=1;strokeColor={GREY};fontSize=10;labelBackgroundColor=#FFFFFF;", label, edge=True, src=s, tgt=t)

    def text(self, label, x, y, w=300, h=24, size=11, bold=False, color="#212529", align="left"):
        return self.add(
            f"text;html=1;whiteSpace=wrap;align={align};verticalAlign=middle;fontSize={size};fontColor={color};"
            f"{'fontStyle=1;' if bold else ''}",
            label, x, y, w, h,
        )

    def legend(self, x, y):
        self.text("Legend", x, y, 120, 20, 12, True)
        for i, (c, t) in enumerate([(OURS, "Built in this repo"), (EXT, "Outside system / user tool"),
                                    (DATA, "Data store / queue / cache"), (INFRA, "Hosting / CI / network"),
                                    (RED, "Failure path")]):
            self.add(f"rounded=1;html=1;fillColor={FILL[c]};strokeColor={c};strokeWidth=1.5;", "", x, y + 26 + i * 22, 16, 14)
            self.text(t, x + 24, y + 21 + i * 22, 190, 22, 11)

    def table(self, title, fields, x, y, color=DATA, w=240):
        h = 26 + 16 * len(fields)
        cid = self.add(
            f"swimlane;fontStyle=1;startSize=26;fillColor={FILL.get(color, '#fff')};strokeColor={color};html=1;fontSize=12;",
            title, x, y, w, h,
        )
        self.add("text;html=1;align=left;verticalAlign=top;spacingLeft=6;fontSize=10;whiteSpace=wrap;",
                 "<br>".join(fields), 0, 26, w, h - 26, parent=cid)
        return cid

    def az(self, path, label, x, y, size=50):
        return self.add(
            f"image;aspect=fixed;html=1;points=[];align=center;fontSize=11;image=img/lib/azure2/{path}.svg;"
            "verticalLabelPosition=bottom;verticalAlign=top;labelBackgroundColor=#FFFFFF;",
            label, x, y, size, size,
        )

    def phone(self, label, x, y, color=OURS):
        return self.add(
            f"shape=mxgraph.android.phone2;strokeWidth=2;html=1;fillColor={FILL[color]};strokeColor={color};"
            "verticalLabelPosition=bottom;verticalAlign=top;fontSize=11;whiteSpace=wrap;",
            label, x, y, 50, 90,
        )

    def state(self, label, x, y, color=OURS, w=150, h=50):
        return self.add(
            f"rounded=1;arcSize=30;html=1;whiteSpace=wrap;fillColor={FILL[color]};strokeColor={color};fontSize=11;",
            label, x, y, w, h,
        )

    def dot(self, x, y):
        return self.add("ellipse;html=1;fillColor=#212529;strokeColor=none;", "", x, y, 20, 20)

    def xml(self):
        edges = [c for c in self.cells if 'edge="1"' in c]
        others = [c for c in self.cells if 'edge="1"' not in c]
        body = '<mxCell id="0"/><mxCell id="1" parent="0"/>' + "".join(edges + others)
        return (
            f'<diagram id="{self.key}" name="{escape(self.name)}"><mxGraphModel dx="{self.w}" dy="{self.h}" grid="1" gridSize="10" '
            f'guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="{self.w}" '
            f'pageHeight="{self.h}" math="0" shadow="0"><root>{body}</root></mxGraphModel></diagram>'
        )


pages = []


def msg(p, xs, a, b, label, y, color="#212529"):
    p.add(f"endArrow=block;endFill=1;html=1;strokeColor={color};fontSize=10;labelBackgroundColor=#FFFFFF;fontColor={color};", label, edge=True)
    p.cells[-1] = p.cells[-1].replace('<mxGeometry relative="1" as="geometry"></mxGeometry>',
        f'<mxGeometry relative="1" as="geometry"><mxPoint x="{xs[a]}" y="{y}" as="sourcePoint"/><mxPoint x="{xs[b]}" y="{y}" as="targetPoint"/></mxGeometry>')


def lifelines(p, cols, top=90, gap=270, x0=60, height=780):
    xs = []
    for i, (n, c) in enumerate(cols):
        x = x0 + i * gap
        xs.append(x + 90)
        p.box(f"<b>{n}</b>", x, top, 180, 40, c)
        p.add(f"line;strokeWidth=1;direction=south;html=1;dashed=1;strokeColor={GREY};", "", x + 89, top + 40, 2, height)
    return xs




# ---------- 1. Context ----------
p = Page("ctx", "1 System context", 1450, 720)
p.title("System context (C4 level 1)", "Embedded Shopify app: B2B tier prices and bundles, applied by Rust functions inside Shopify checkout")
merchant = p.person("Merchant staff", 60, 170)
buyer = p.person("B2B buyers and shoppers", 60, 470)
app = p.box("<b>B2B Pricing &amp; Bundles</b><br>embedded admin app, sync worker,<br>2 Rust functions, theme + checkout blocks", 420, 290, 340, 110, OURS)
admin = p.box("<b>Shopify admin</b><br>App Bridge frame, session tokens,<br>billing approval", 880, 120, 320, 70, EXT)
api = p.box("<b>Shopify Admin GraphQL API 2026-10</b><br>discounts, cart transform, metafields,<br>subscriptions, webhooks", 880, 290, 320, 80, EXT)
checkout = p.box("<b>Shopify storefront and checkout</b><br>runs the wasm functions per cart,<br>renders app blocks", 880, 480, 320, 80, EXT)
p.arrow(merchant, admin, "1 opens the app")
p.arrow(admin, app, "2 iframe + id_token (HS256)", points=[(800, 155), (800, 300)])
p.arrow(app, api, "3 GraphQL over HTTPS")
p.arrow(api, app, "4 webhooks, HMAC signed", dashed=True, points=[(820, 360), (820, 380)])
p.arrow(buyer, checkout, "5 cart, checkout", points=[(500, 520)])
p.arrow(api, checkout, "6 functions + config deployed", dashed=True)
p.legend(1240, 520)
pages.append(p)

# ---------- 2. Containers ----------
p = Page("cont", "2 Containers", 1650, 860)
p.title("Containers (C4 level 2)", "Web and worker share one image; the outbox table is the only path from a change to Shopify")
p.group("Our app (ECS Fargate)", 340, 100, 640, 470, OURS)
web = p.box("<b>Web</b><br>React Router 7, Polaris web components<br>authenticate.admin, billing, webhooks<br>Node 24, :3000", 380, 150, 260, 110, OURS)
worker = p.box("<b>Sync worker</b><br>claims jobs FOR UPDATE SKIP LOCKED<br>backoff + jitter, DLQ after 8 tries", 680, 150, 260, 110, OURS)
pg = p.db("<b>PostgreSQL 17</b><br>rules, bundles, sessions<br>SyncJob outbox, WebhookEvent inbox<br>AuditLog", 520, 360, 240, 120)
p.arrow(web, pg, "Prisma, tx: change + job")
p.arrow(worker, pg, "claim / finish")
p.group("Shopify", 1060, 100, 540, 700, EXT)
apiS = p.box("<b>Admin GraphQL API</b><br>leaky bucket 1000 pts, 50/s", 1100, 150, 240, 70, EXT)
fnD = p.box("<b>tier-discount.wasm</b><br>Rust, cart.lines.discounts.generate.run<br>70 KB, 3.06M instr @ 200 lines", 1100, 300, 260, 80, OURS)
fnB = p.box("<b>bundle-transform.wasm</b><br>Rust, cart.transform.run<br>55 KB, 6.9M instr @ 200 lines", 1100, 410, 260, 80, OURS)
theme = p.box("<b>Theme app blocks</b><br>volume table, bundle builder", 1100, 530, 240, 60, OURS)
chk = p.box("<b>Checkout UI block</b><br>Preact, tier progress", 1360, 530, 200, 60, OURS)
mfs = p.db("Metafields ($app)<br>function configuration<br>storefront summary", 1400, 140, 170, 100)
p.arrow(worker, apiS, "HTTPS GraphQL, 10 s timeout")
p.arrow(apiS, web, "webhooks (HMAC)", dashed=True, points=[(1220, 120), (510, 120)])
p.arrow(apiS, mfs, "metafieldsSet")
p.arrow(mfs, fnD, "input query", points=[(1450, 340)])
p.arrow(mfs, fnB, "", points=[(1450, 450)])
p.arrow(mfs, theme, "app.metafields", dashed=True, points=[(1530, 510), (1220, 510)])
p.arrow(mfs, chk, "appMetafields", dashed=True, points=[(1530, 520)])
p.box("<b>Prometheus + Grafana</b><br>/metrics, alerts on DLQ and backlog", 380, 610, 300, 60, INFRA)
p.box("<b>CloudWatch logs</b><br>JSON lines with request / job ids", 700, 610, 260, 60, INFRA)
p.legend(60, 640)
pages.append(p)

# ---------- 3. Deployment ----------
p = Page("dep", "3 Deployment", 1600, 900)
p.title("Deployment on AWS (deploy/terraform)", "Two AZs, private subnets for tasks and database, secrets in Secrets Manager")
cloud = p.aws_group("cloud", "AWS us-east-1", 40, 90, 1180, 780, "#232F3E")
vpc = p.aws_group("vpc", "VPC 10.40.0.0/16", 70, 140, 1120, 700, "#8C4FFF")
p.aws_group("public", "Public subnets", 100, 190, 1060, 150, "#7AA116", dashed=True)
p.aws_group("private", "Private subnets (app)", 100, 370, 1060, 220, "#00A4A6", dashed=True)
p.aws_group("private", "Database subnets", 100, 620, 1060, 190, "#C925D1", dashed=True)
alb = p.aws("application_load_balancer", "ALB :443, TLS 1.3", 300, 230, AWS_NET)
nat = p.aws("nat_gateway", "NAT gateway", 800, 230, AWS_NET)
web1 = p.aws("fargate", "web task (2 to 8)\nCPU target 60%", 260, 440, AWS_COMPUTE)
wrk = p.aws("fargate", "worker task", 560, 440, AWS_COMPUTE)
mig = p.aws("fargate", "migrate task\n(one-off per deploy)", 840, 440, AWS_COMPUTE)
rds = p.aws("rds", "RDS PostgreSQL 17\nMulti-AZ, encrypted", 460, 680, AWS_DB)
sm = p.aws("secrets_manager", "Secrets Manager", 1280, 300, AWS_SEC)
cw = p.aws("cloudwatch", "CloudWatch logs\n+ 5xx alarm", 1280, 470, AWS_MGMT)
shop = p.box("<b>Shopify</b><br>admin, Admin API, checkout", 1270, 640, 220, 70, EXT)
p.arrow(alb, web1, "HTTP :3000")
p.arrow(web1, rds, "5432")
p.arrow(wrk, rds, "")
p.arrow(wrk, nat, "443 to Shopify", points=[(587, 395), (827, 395)])
p.arrow(nat, shop, "", points=[(1380, 255)])
p.arrow(sm, web1, "task secrets", dashed=True, points=[(1300, 400), (290, 400)])
p.arrow(web1, cw, "awslogs", dashed=True, points=[(290, 560), (1300, 560)])
p.arrow(shop, alb, "webhooks, app iframe", points=[(1380, 860), (20, 860), (20, 255)])
pages.append(p)

# ---------- 4. Data flow ----------
p = Page("flow", "4 Data flow", 1650, 760)
p.title("A rule change on its way to checkout", "Saved once with its job; the job pushes the current state, so repeats and reordering are harmless")
steps = [("Merchant saves rule<br>(version n)", EXT), ("Validate, lock shop row,<br>plan limit check", OURS),
         ("PricingRule + tiers<br>AuditLog<br>SyncJob (dedupeKey)", DATA), ("Worker claims<br>SKIP LOCKED", OURS),
         ("discountAutomaticAppCreate/Update<br>metafield = function config", EXT), ("Rust function reads config<br>on every cart", OURS)]
prev = None
for i, (label, color) in enumerate(steps):
    x = 40 + i * 265
    b = p.db(label, x, 140, 230, 100) if color == DATA else p.box(label, x, 150, 230, 80, color)
    if prev:
        p.arrow(prev, b, "one transaction" if i == 2 else "")
    prev = b
sumy = p.box("Storefront summary<br>pricing.tiers (app installation)<br>$app:tiers (shop)", 1100, 360, 280, 80, OURS)
blocks = p.box("Theme volume table +<br>checkout tier progress", 1100, 500, 280, 60, OURS)
p.arrow(prev, sumy, "same job, after the discount")
p.arrow(sumy, blocks, "")
wh = p.box("Shopify webhook<br>products/delete", 60, 380, 220, 60, EXT)
inbox = p.db("WebhookEvent insert<br>(event id, unique)", 330, 370, 200, 80)
job2 = p.box("VARIANT_DELETED job<br>nodes(ids) check", 590, 380, 220, 60, OURS)
broken = p.box("Bundle BROKEN,<br>config rewritten without it", 850, 380, 220, 60, OURS)
p.arrow(wh, inbox, "HMAC ok")
p.arrow(inbox, job2, "new id only")
p.arrow(job2, broken, "")
p.text("Repeat delivery: insert finds the id, nothing else happens (8001 unique of 12001 deliveries at 200/s -> 8001 jobs).", 60, 470, 900, 22, 11, color="#C92A2A")
pages.append(p)

# ---------- 5. Sequence ----------
p = Page("seq", "5 Sequence", 1700, 1000)
p.title("Sequence: sync a rule, with throttling, failure and dead letter", "Shopify answers THROTTLED or 5xx: retry after max(bucket refill, 2^n s jitter); userErrors: dead, replay from Sync status")
xs = lifelines(p, [("Merchant", EXT), ("Web", OURS), ("Postgres", DATA), ("Worker", OURS), ("Admin API", EXT), ("Checkout", EXT)], height=860)
y = 160
for a, b, label, color in [
    (0, 1, "1 POST rule (version 3)", "#212529"),
    (1, 2, "2 one tx: rule v3 + job", "#212529"),
    (1, 0, "3 Saved, queued", "#212529"),
    (3, 2, "4 claim: UPDATE ... FOR UPDATE SKIP LOCKED", "#212529"),
    (3, 4, "5 discountAutomaticAppUpdate", "#212529"),
    (4, 3, "6 errors: THROTTLED (bucket empty)", RED),
    (3, 2, "7 status PENDING, runAfter = now + 2.4 s", RED),
    (3, 4, "8 retry: discountAutomaticAppUpdate", "#212529"),
    (4, 3, "9 ok", "#212529"),
    (3, 4, "10 discountAutomaticActivate + metafieldsSet summary", "#212529"),
    (3, 2, "11 job DONE", "#212529"),
    (5, 4, "12 next cart runs tier-discount.wasm with new config", "#212529"),
    (3, 4, "13 another job: update a discount deleted in Shopify", "#212529"),
    (4, 3, "14 userErrors: Discount does not exist", RED),
    (3, 2, "15 status DEAD (no retry for rejected input)", RED),
    (0, 1, "16 Sync status: Retry -> attempts reset, PENDING", "#212529"),
]:
    msg(p, xs, a, b, label, y, color)
    y += 48
p.text("Stale version at step 2: 0 rows updated -> 409 Edit conflict, nothing queued.", 60, y + 10, 900, 22, 11, color="#C92A2A")
pages.append(p)

# ---------- 6. Use cases ----------
p = Page("uc", "6 Use cases", 1400, 960)
p.title("Use cases", "Who does what: one column per actor")
m = p.person("Merchant staff", 60, 260)
b = p.person("B2B buyer", 60, 720)
s = p.person("Shopify (webhooks)", 1250, 450)
p.group("B2B Pricing &amp; Bundles", 260, 90, 900, 850, OURS)
ucs_m = ["Choose a plan (Shopify billing)", "Create volume tiers for B2B or tagged buyers", "Scope tiers to products or collections",
         "Preview the price for a quantity", "Build a bundle with a discount", "See sync status, retry dead changes"]
ucs_b = ["See the volume table on the product page", "Add a bundle in one click", "See how many more units reach the next tier", "Get the tier price at checkout"]
ucs_s = ["Product deleted: mark bundles broken", "Subscription changed: update plan", "App uninstalled: clear sessions and jobs"]
UC = "ellipse;html=1;whiteSpace=wrap;fontSize=11;"
for i, t in enumerate(ucs_m):
    p.line(m, p.add(UC + "fillColor=#E7F5FF;strokeColor=#1971C2;", t, 300, 120 + i * 72, 340, 56))
for i, t in enumerate(ucs_b):
    p.line(b, p.add(UC + "fillColor=#E7F5FF;strokeColor=#1971C2;", t, 300, 600 + i * 78, 340, 56))
for i, t in enumerate(ucs_s):
    p.line(s, p.add(UC + "fillColor=#FFF4E6;strokeColor=#E8590C;", t, 780, 360 + i * 90, 320, 56))
pages.append(p)

# ---------- 7. Modules ----------
p = Page("mod", "7 Modules", 1600, 860)
p.title("Modules and classes (C4 level 4)", "Domain code has no framework or database imports; Shopify is behind the AdminGateway port")
p.group("app/domain (pure TypeScript)", 40, 90, 460, 330, OURS)
p.table("pricing-rule.ts", ["validateRule(input): FieldErrors", "toFunctionConfiguration(input)", "previewPercentOff(tiers, qty)", "normalizeTags(tags)"], 70, 130, OURS, 400)
p.table("bundle.ts", ["validateBundle(input)", "toBundleConfiguration(bundles)", "MAX_ACTIVE_BUNDLES = 100"], 70, 270, OURS, 400)
p.group("app/server (application + adapters)", 540, 90, 620, 560, OURS)
rs = p.table("rulesService(db)", ["save(shop, actor, input, {id, version})", "setStatus, remove (soft)", "assertActiveRuleLimit(tx) FOR UPDATE"], 570, 130, OURS, 280)
bs = p.table("bundlesService(db)", ["save, remove", "markBroken(shop, variantIds)"], 860, 130, OURS, 270)
ob = p.table("outbox.enqueue(tx, ...)", ["upsert on dedupeKey"], 570, 270, DATA, 280)
wk = p.table("createWorker(db, gatewayFor)", ["claim(n) SKIP LOCKED", "run(job): RULE_SYNC, BUNDLE_SYNC,", "  VARIANT_DELETED", "backoffMs(n), retryDead(id)", "tick(): coalesce bundle syncs"], 860, 250, OURS, 270)
gw = p.table("&lt;&lt;port&gt;&gt; AdminGateway", ["createTierDiscount / update / delete", "setDiscountActive", "ensureCartTransform", "setBundleConfiguration(compareDigest)", "setStorefrontSummary, existingIds, search"], 570, 400, EXT, 280)
wh = p.table("handleWebhook(db, input)", ["inbox insert + effect, one tx", "normalizeTopic(topic)"], 860, 440, OURS, 270)
p.table("errors.ts", ["ValidationError 422, ConflictError 409", "PlanLimitError 402, NotFound 404", "toProblem(): RFC 9457"], 570, 560, OURS, 280)
p.group("extensions (Rust, wasm32-unknown-unknown)", 1200, 90, 360, 560, OURS)
p.table("tier-discount", ["pricing::decide(rule, buyer, lines)", "pricing::best_tier(tiers, qty)", "cart_lines_discounts_generate_run"], 1220, 130, OURS, 320)
p.table("bundle-transform", ["bundles::plan(bundles, lines)", "bundles::same_id (tail compare)", "cart_transform_run"], 1220, 290, OURS, 320)
p.table("contracts/*.schema.json", ["function-configuration", "bundle-configuration", "shopify/admin-2026-10.graphql"], 1220, 450, DATA, 320)
p.arrow(rs, ob, "")
p.arrow(wk, gw, "uses")
p.legend(60, 640)
pages.append(p)

# ---------- 8. ERD ----------
p = Page("erd", "8 ERD", 1600, 860)
p.title("Entity relationships (PostgreSQL)", "Money as numeric(5,2), times timestamptz, CHECK constraints for every bounded value")
shop_t = p.table("Shop", ["PK domain text", "plan NONE|STARTER|GROWTH", "cartTransformId text", "installedAt, uninstalledAt"], 60, 120)
rule_t = p.table("PricingRule", ["PK id uuid", "FK shopDomain", "title, status, eligibility", "shopifyDiscountId UNIQUE", "version int (optimistic lock)", "deletedAt (soft delete)"], 400, 100)
tier_t = p.table("PriceTier", ["PK id uuid", "FK ruleId", "minQuantity >= 1", "percentOff numeric(5,2) 0..100", "UNIQUE(ruleId, minQuantity)"], 760, 60)
tgt_t = p.table("RuleTarget", ["PK id uuid", "FK ruleId", "kind PRODUCT|COLLECTION", "gid, label", "UNIQUE(ruleId, gid)"], 760, 230)
tag_t = p.table("RuleCustomerTag", ["PK (ruleId, tag)"], 760, 400)
bun_t = p.table("Bundle", ["PK id uuid", "FK shopDomain", "parentVariantId", "percentOff numeric(5,2)", "status DRAFT|ACTIVE|BROKEN", "version, deletedAt", "UNIQUE(shopDomain, parentVariantId)"], 400, 400)
comp_t = p.table("BundleComponent", ["PK id uuid", "FK bundleId", "variantId (indexed)", "quantity 1..2000", "UNIQUE(bundleId, variantId)"], 760, 520)
job_t = p.table("SyncJob (outbox)", ["PK id uuid", "FK shopDomain", "kind, aggregateId", "dedupeKey UNIQUE", "status, attempts >= 0", "runAfter, lockedUntil", "INDEX(status, runAfter)"], 1120, 100)
wh_t = p.table("WebhookEvent (inbox)", ["PK eventId", "shopDomain, topic, receivedAt"], 1120, 330)
aud_t = p.table("AuditLog", ["PK id uuid", "FK shopDomain", "actor, action, entity, entityId", "detail jsonb", "INDEX(shopDomain, at)"], 1120, 450)
ses_t = p.table("Session (Shopify)", ["PK id", "shop (indexed)", "accessToken, refreshToken", "expires timestamptz"], 60, 400)
for a, b in [(shop_t, rule_t), (rule_t, tier_t), (rule_t, tgt_t), (rule_t, tag_t), (shop_t, bun_t), (bun_t, comp_t), (shop_t, job_t), (shop_t, aud_t)]:
    p.arrow(a, b, "1:n")
pages.append(p)

# ---------- 9. State machines ----------
p = Page("sm", "9 State machines", 1600, 760)
p.title("State machines", "Sync job (outbox) and bundle lifecycle")
p.text("SyncJob", 60, 90, 200, 24, 13, True)
d0 = p.dot(60, 160)
pend = p.state("PENDING", 140, 145)
run = p.state("RUNNING<br>lockedUntil = now + 60 s", 380, 145, w=180)
done = p.state("DONE", 660, 100, DATA)
dead = p.state("DEAD<br>(dead letter)", 660, 220, RED)
p.arrow(d0, pend, "")
p.arrow(pend, run, "claimed (SKIP LOCKED)")
p.arrow(run, done, "ok / superseded")
p.arrow(run, pend, "retryable: runAfter = backoff", RED, points=[(470, 280), (215, 280)])
p.arrow(run, dead, "userErrors or attempts = 8", RED)
p.arrow(dead, pend, "merchant retries (attempts = 0)", points=[(735, 330), (215, 330)])
p.arrow(run, run, "lock expired: claimed again", dashed=True, points=[(470, 110), (560, 110)])
p.text("Bundle", 60, 420, 200, 24, 13, True)
d1 = p.dot(60, 490)
draft = p.state("DRAFT", 140, 475)
act = p.state("ACTIVE<br>in cart transform config", 380, 475, w=180)
brk = p.state("BROKEN<br>removed from config", 660, 475, RED, w=180)
deleted = p.state("deleted (soft)", 380, 610)
p.arrow(d1, draft, "")
p.arrow(draft, act, "activate (plan limit)")
p.arrow(act, draft, "deactivate", points=[(470, 560), (215, 560)])
p.arrow(act, brk, "products/delete for a component", RED)
p.arrow(brk, act, "merchant replaces item, saves", points=[(750, 450), (470, 450)])
p.arrow(act, deleted, "delete")
pages.append(p)

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text('<mxfile host="generate_diagrams.py">' + "".join(pg.xml() for pg in pages) + "</mxfile>\n", encoding="utf-8")
print(f"{OUT}: {len(pages)} pages")
