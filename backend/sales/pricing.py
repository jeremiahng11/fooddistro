"""Price resolution.

B2C: retail price in the location's currency.
B2B (most specific wins):
    1. reseller rule on the variant
    2. reseller rule on the item
    3. reseller rule on the category
    4. reseller's tier discount off retail
    5. the variant's base B2B price
"""
from decimal import Decimal

from core_utils.money import q

from .models import PriceRule


class PriceContext:
    def __init__(self, currency, reseller=None):
        self.currency = currency
        self.reseller = reseller
        self.by_variant, self.by_item, self.by_category = {}, {}, {}
        if reseller is not None:
            for r in PriceRule.objects.filter(reseller=reseller):
                if r.scope == PriceRule.Scope.VARIANT:
                    self.by_variant[r.variant_id] = r
                elif r.scope == PriceRule.Scope.ITEM:
                    self.by_item[r.item_id] = r
                else:
                    self.by_category[r.category_id] = r
        self.tier_pct = (reseller.tier.discount_percent if reseller is not None and reseller.tier_id else None)

    @staticmethod
    def _price_obj(variant, currency):
        # Uses prefetched prices when available (no extra query).
        for p in variant.prices.all():
            if p.currency == currency:
                return p
        return None

    def retail(self, variant):
        p = self._price_obj(variant, self.currency)
        return p.retail_price if p else None

    def price(self, variant):
        """Returns (unit_price, retail_price, source) or (None, None, None) if not sold in this currency."""
        p = self._price_obj(variant, self.currency)
        if p is None:
            return None, None, None
        if self.reseller is None:
            return p.retail_price, p.retail_price, "retail"
        rule = (self.by_variant.get(variant.id) or self.by_item.get(variant.item_id)
                or self.by_category.get(variant.item.category_id))
        if rule is not None:
            if rule.kind == PriceRule.Kind.FIXED:
                return q(rule.value), p.retail_price, f"{rule.scope}_fixed"
            return q(p.retail_price * (Decimal(100) - rule.value) / 100), p.retail_price, f"{rule.scope}_percent"
        if self.tier_pct is not None:
            return q(p.retail_price * (Decimal(100) - self.tier_pct) / 100), p.retail_price, "tier"
        return p.b2b_price, p.retail_price, "base_b2b"
