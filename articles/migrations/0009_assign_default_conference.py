from django.db import migrations


def assign_default_conference(apps, schema_editor):
    Conference = apps.get_model('articles', 'Conference')
    Article = apps.get_model('articles', 'Article')
    ConferenceDeadline = apps.get_model('articles', 'ConferenceDeadline')
    ConferenceScheduleConfig = apps.get_model('articles', 'ConferenceScheduleConfig')
    Room = apps.get_model('articles', 'Room')
    AgendaSession = apps.get_model('articles', 'AgendaSession')

    schedule_cfg = ConferenceScheduleConfig.objects.order_by('id').first()
    default_year = schedule_cfg.start_date.year if schedule_cfg and schedule_cfg.start_date else 2026

    conf = Conference.objects.filter(is_active=True).first()
    if not conf:
        conf = Conference.objects.create(
            name=f'SciConf {default_year}',
            year=default_year,
            description='Edición principal de la conferencia científica SciConf.',
            is_active=True,
        )

    Article.objects.filter(conference__isnull=True).update(conference=conf)
    Room.objects.filter(conference__isnull=True).update(conference=conf)
    AgendaSession.objects.filter(conference__isnull=True).update(conference=conf)

    first_deadline = ConferenceDeadline.objects.order_by('id').first()
    if first_deadline and first_deadline.conference_id is None:
        first_deadline.conference = conf
        first_deadline.save(update_fields=['conference'])

    if schedule_cfg and schedule_cfg.conference_id is None:
        schedule_cfg.conference = conf
        schedule_cfg.save(update_fields=['conference'])


class Migration(migrations.Migration):

    dependencies = [
        ('articles', '0008_conference_alter_notification_type_alter_room_name_and_more'),
    ]

    operations = [
        migrations.RunPython(assign_default_conference, migrations.RunPython.noop),
    ]
