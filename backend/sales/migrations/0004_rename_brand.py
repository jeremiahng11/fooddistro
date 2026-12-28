from django.db import migrations, models


def rename(apps, schema_editor):
    # Sites created before the rename stored the old default brand name.
    apps.get_model("sales", "SiteConfig").objects.filter(brand_name="HarvestLink").update(brand_name="FoodDistro")


class Migration(migrations.Migration):
    dependencies = [("sales", "0003_alter_order_payment_method")]
    operations = [
        migrations.AlterField("siteconfig", "brand_name", models.CharField(default="FoodDistro", max_length=80)),
        migrations.RunPython(rename, migrations.RunPython.noop),
    ]
