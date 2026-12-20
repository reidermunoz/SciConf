from django.db import models
from django.conf import settings


class Conference(models.Model):
    """Edición de una conferencia científica gestionada en SciConf (soporte multi-edición)."""
    name = models.CharField(max_length=160, verbose_name='Nombre de la conferencia')
    year = models.PositiveIntegerField(verbose_name='Año / Edición')
    description = models.TextField(blank=True, default='', verbose_name='Descripción')
    is_active = models.BooleanField(default=True, verbose_name='Edición activa por defecto')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-is_active', '-year', '-created_at']
        verbose_name = 'Conferencia / Edición'
        verbose_name_plural = 'Conferencias / Ediciones'

    def __str__(self):
        return f"{self.name} ({self.year})"

    @classmethod
    def get_default(cls):
        active = cls.objects.filter(is_active=True).first()
        if active:
            return active
        existing = cls.objects.first()
        if existing:
            return existing
        return cls.objects.create(
            name='SciConf 2026',
            year=2026,
            description='Edición principal de la conferencia científica SciConf.',
            is_active=True,
        )


class ThematicLine(models.TextChoices):
        INTELLIGENT_SYSTEMS = 'Sistemas Inteligentes', 'Sistemas Inteligentes'
        IT_TECHNOLOGIES = 'Tecnologias en informática', 'Tecnologias en informática'
        CS_EDUCATION = 'Educación en informática', 'Educación en informática'
        SOFTWARE_SYSTEMS = 'Sistemas de software', 'Sistemas de software'
        SOFTWARE_IN_PRACTICE = 'Software en la práctica', 'Software en la práctica'

class ArticleStatus(models.TextChoices):
    POSTULADO = 'POSTULADO', 'Postulado'
    EN_REVISION = 'EN_REVISION', 'En revisión'
    ACEPTADO = 'ACEPTADO', 'Aceptado'
    RECHAZADO = 'RECHAZADO', 'Rechazado'
    CORRECCION_ENTREGADA = 'CORRECCION_ENTREGADA', 'Corrección entregada'
    CON_AVAL_PRESENTACION = 'CON_AVAL_PRESENTACION', 'Con aval para presentación'
    FINAL_ENTREGADO = 'FINAL_ENTREGADO', 'Versión final entregada'
    CON_AVAL_PUBLICACION = 'CON_AVAL_PUBLICACION', 'Con aval para publicación'

class VersionType(models.TextChoices):
    INICIAL = 'INICIAL', 'Propuesta inicial'
    CORREGIDA = 'CORREGIDA', 'Versión corregida para presentación'
    FINAL = 'FINAL', 'Versión final para publicación'

class Article(models.Model):
        conference = models.ForeignKey(
                Conference,
                on_delete=models.CASCADE,
                related_name='articles',
                null=True,
                blank=True,
                verbose_name='Conferencia / Edición'
        )
        title=models.CharField(max_length=255, verbose_name='Título')
        abstract = models.TextField(verbose_name='Resumen')
        keywords = models.CharField(max_length=255, blank=True, default='', verbose_name='Palabras clave')
        thematic_line = models.CharField(
                max_length=50, 
                choices=ThematicLine.choices, 
                verbose_name='Línea temática'
        )
        author = models.ForeignKey(
                settings.AUTH_USER_MODEL,
                on_delete=models.CASCADE,
                related_name='articles',
                verbose_name='Autor'
        )
        is_active = models.BooleanField(
                default=True, 
                verbose_name='Habilitado para la conferencia'
        )
        # Motivo opcional cuando el comite científico decide no habilitar el artículo para la conferencia
        deactivation_reason = models.TextField(
                blank=True, 
                null=True, 
                verbose_name='Motivo de deshabilitación'
        )
        status = models.CharField(
            max_length=30,
            choices=ArticleStatus.choices,
            default=ArticleStatus.POSTULADO,
            verbose_name='Estado'
        )
        created_at = models.DateTimeField(auto_now_add=True, verbose_name='Fecha de postulación')
        updated_at = models.DateTimeField(auto_now=True, verbose_name='Última fecha de modificación')

        class Meta:
            ordering = ['-created_at']
            verbose_name = 'Artículo'
            verbose_name_plural = 'Artículos'

        def save(self, *args, **kwargs):
            if self.conference_id is None:
                self.conference = Conference.get_default()
            super().save(*args, **kwargs)

        def __str__(self):
            return f"{self.title} - {self.author.get_full_name() or self.author.username}"


class ArticleCoAuthor(models.Model):
    article = models.ForeignKey(
        Article,
        on_delete=models.CASCADE,
        related_name='coauthors',
        verbose_name='Artículo'
    )
    first_name = models.CharField(max_length=150, verbose_name='Nombre')
    last_name = models.CharField(max_length=150, verbose_name='Apellido')
    email = models.EmailField(verbose_name='Correo electrónico')
    university = models.CharField(max_length=150, verbose_name='Universidad de afiliación')

    class Meta:
        verbose_name = 'Coautor'
        verbose_name_plural = 'Coautores'

    def __str__(self):
        return f"{self.first_name} {self.last_name} ({self.university})"

class ArticleVersion(models.Model):
    article = models.ForeignKey(
        Article,
        on_delete=models.CASCADE,
        related_name='versions',
        verbose_name='Artículo'
    )
    version_type = models.CharField(
        max_length=20,
        choices=VersionType.choices,
        verbose_name='Tipo de versión'
    )
    file = models.FileField(
        upload_to='articles/pdfs/',
        verbose_name='Archivo PDF del artículo'
    )

    # Solo obligatorio en la versión FINAL:
    copyright_file = models.FileField(
        upload_to='articles/copyright/',
        null=True,
        blank=True,
        verbose_name='Cesión de copyright (PDF)'
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='Fecha de subida')
    class Meta:
        ordering = ['-created_at']
        verbose_name = 'Versión de artículo'
        verbose_name_plural = 'Versiones de artículos'

    def __str__(self):
        return f"{self.article.title} - {self.get_version_type_display()}"

class ArticleReview(models.Model):
    article = models.ForeignKey(
        Article,
        on_delete=models.CASCADE,
        related_name='reviews',
        verbose_name='Artículo'
    )
    evaluator = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='article_reviews',
        verbose_name='Evaluador (Comité Científico)'
    )
    # Primera evaluación (Aceptado / Rechazado):
    originality_score = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        verbose_name='Originalidad (1-5)'
    )
    relevance_score = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        verbose_name='Pertinencia (1-5)'
    )
    technical_quality_score = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        verbose_name='Calidad Técnica (1-5)'
    )
    comments = models.TextField(
        blank=True,
        null=True,
        verbose_name='Comentarios y retroalimentación'
    )
    is_approved = models.BooleanField(
        null=True,
        blank=True,
        verbose_name='¿Aprobado para la conferencia?'
    )
    reviewed_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name='Fecha de evaluación'
    )
    # Aval para presentación (fase de corrección):
    presentation_endorsement = models.BooleanField(
        default=False,
        verbose_name='Aval para presentación'
    )
    presentation_decision = models.BooleanField(
        null=True,
        blank=True,
        verbose_name='Decisión aval presentación'
    )
    presentation_endorsed_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name='Fecha aval presentación'
    )
    # Aval para publicación (fase final):
    publication_endorsement = models.BooleanField(
        default=False,
        verbose_name='Aval para publicación'
    )
    publication_endorsed_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name='Fecha aval publicación'
    )
    class Meta:
        # Un mismo miembro del comité solo puede ser asignado una vez al mismo artículo:
        unique_together = ('article', 'evaluator')
        verbose_name = 'Revisión de artículo'
        verbose_name_plural = 'Revisiones de artículos'
    def __str__(self):
        return f"Revisión de {self.evaluator.username} para {self.article.title}"

class ConferenceDeadline(models.Model):
    """Fechas límite para una edición de conferencia."""
    conference = models.OneToOneField(
        Conference,
        on_delete=models.CASCADE,
        related_name='deadline_config',
        null=True,
        blank=True,
        verbose_name='Conferencia / Edición'
    )
    submissions_deadline = models.DateTimeField(
        verbose_name='Límite de postulación inicial'
    )
    reviews_deadline = models.DateTimeField(
        verbose_name='Límite de revisiones por jurados'
    )
    corrections_deadline = models.DateTimeField(
        verbose_name='Límite de entrega de correcciones'
    )
    final_deadline = models.DateTimeField(
        verbose_name='Límite de entrega de versión final y copyright'
    )
    copyright_template = models.FileField(
        upload_to='conference/copyright_templates/',
        null=True,
        blank=True,
        verbose_name='Plantilla oficial de copyright (PDF)'
    )
    class Meta:
        verbose_name = 'Fecha límite de la conferencia'
        verbose_name_plural = 'Fechas límite de la conferencia'

    def save(self, *args, **kwargs):
        if self.conference_id is None:
            self.conference = Conference.get_default()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"Fechas límite - {self.conference}" if self.conference_id else "Fechas límite de SciConf"


class AgendaStatus(models.TextChoices):
    BORRADOR = 'BORRADOR', 'Borrador'
    PUBLICADA = 'PUBLICADA', 'Publicada'


class ConferenceScheduleConfig(models.Model):
    """Configuración general del horario, fechas y estado de la agenda de una edición."""
    conference = models.OneToOneField(
        Conference,
        on_delete=models.CASCADE,
        related_name='schedule_config',
        null=True,
        blank=True,
        verbose_name='Conferencia / Edición'
    )
    start_date = models.DateField(verbose_name='Fecha de inicio de la conferencia')
    end_date = models.DateField(verbose_name='Fecha de fin de la conferencia')
    daily_start_time = models.TimeField(default='08:00', verbose_name='Hora de inicio de jornada diaria')
    daily_end_time = models.TimeField(default='18:00', verbose_name='Hora de fin de jornada diaria')
    lunch_start_time = models.TimeField(default='12:00', verbose_name='Hora de inicio de almuerzo')
    lunch_end_time = models.TimeField(default='14:00', verbose_name='Hora de fin de almuerzo')
    presentation_duration_minutes = models.PositiveIntegerField(
        default=45,
        verbose_name='Duración estándar de cada ponencia (minutos)'
    )
    agenda_status = models.CharField(
        max_length=20,
        choices=AgendaStatus.choices,
        default=AgendaStatus.BORRADOR,
        verbose_name='Estado de la agenda'
    )
    published_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name='Fecha de publicación de la agenda'
    )

    class Meta:
        verbose_name = 'Configuración de agenda de la conferencia'
        verbose_name_plural = 'Configuraciones de agenda de la conferencia'

    def save(self, *args, **kwargs):
        if self.conference_id is None:
            self.conference = Conference.get_default()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"Agenda SciConf ({self.start_date} a {self.end_date}) - {self.agenda_status}"


class Room(models.Model):
    """Sala disponible para sesiones en paralelo durante una edición de la conferencia."""
    conference = models.ForeignKey(
        Conference,
        on_delete=models.CASCADE,
        related_name='rooms',
        null=True,
        blank=True,
        verbose_name='Conferencia / Edición'
    )
    name = models.CharField(max_length=120, verbose_name='Nombre de la sala')
    capacity = models.PositiveIntegerField(default=50, verbose_name='Capacidad')
    is_active = models.BooleanField(default=True, verbose_name='Sala activa')

    class Meta:
        ordering = ['name']
        unique_together = ('conference', 'name')
        verbose_name = 'Sala'
        verbose_name_plural = 'Salas'

    def save(self, *args, **kwargs):
        if self.conference_id is None:
            self.conference = Conference.get_default()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} (Cap. {self.capacity})"


class AgendaSession(models.Model):
    """Sesión temática en una sala, fecha y rango horario específico."""
    conference = models.ForeignKey(
        Conference,
        on_delete=models.CASCADE,
        related_name='sessions',
        null=True,
        blank=True,
        verbose_name='Conferencia / Edición'
    )
    title = models.CharField(max_length=200, verbose_name='Título de la sesión')
    thematic_line = models.CharField(
        max_length=50,
        choices=ThematicLine.choices,
        verbose_name='Línea temática'
    )
    room = models.ForeignKey(
        Room,
        on_delete=models.CASCADE,
        related_name='sessions',
        verbose_name='Sala'
    )
    date = models.DateField(verbose_name='Fecha de la sesión')
    start_time = models.TimeField(verbose_name='Hora de inicio')
    end_time = models.TimeField(verbose_name='Hora de fin')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['date', 'start_time', 'room__name']
        verbose_name = 'Sesión de agenda'
        verbose_name_plural = 'Sesiones de agenda'

    def save(self, *args, **kwargs):
        if self.conference_id is None:
            if self.room_id and self.room.conference_id:
                self.conference_id = self.room.conference_id
            else:
                self.conference = Conference.get_default()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.title} ({self.thematic_line}) - {self.room.name} [{self.date} {self.start_time}-{self.end_time}]"


class AgendaSlot(models.Model):
    """Bloque de presentación de un artículo dentro de una sesión temática."""
    session = models.ForeignKey(
        AgendaSession,
        on_delete=models.CASCADE,
        related_name='slots',
        verbose_name='Sesión'
    )
    article = models.OneToOneField(
        Article,
        on_delete=models.CASCADE,
        related_name='agenda_slot',
        verbose_name='Artículo'
    )
    presenter = models.CharField(
        max_length=200,
        blank=True,
        default='',
        verbose_name='Ponente'
    )
    start_time = models.TimeField(verbose_name='Hora de inicio')
    end_time = models.TimeField(verbose_name='Hora de fin')
    order = models.PositiveSmallIntegerField(default=1, verbose_name='Orden en la sesión')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['session__date', 'start_time', 'order']
        verbose_name = 'Ponencia programada'
        verbose_name_plural = 'Ponencias programadas'

    def __str__(self):
        return f"{self.article.title} ({self.start_time} - {self.end_time})"


class NotificationTargetRole(models.TextChoices):
    ADMIN = 'ADMIN', 'Administrador'
    COMMITTEE = 'COMMITTEE', 'Comité Científico'
    AUTHOR = 'AUTHOR', 'Autor'


class NotificationType(models.TextChoices):
    REVIEW_ASSIGNED = 'REVIEW_ASSIGNED', 'Nueva revisión asignada'
    REVIEW_REMINDER = 'REVIEW_REMINDER', 'Recordatorio de revisión'
    VERSION_UPDATED = 'VERSION_UPDATED', 'Versión actualizada'
    ARTICLE_GRADED = 'ARTICLE_GRADED', 'Artículo calificado'
    CORRECTIONS_REQUIRED = 'CORRECTIONS_REQUIRED', 'Requiere correcciones'
    ARTICLE_APPROVED = 'ARTICLE_APPROVED', 'Aval otorgado'
    ARTICLE_SUBMITTED = 'ARTICLE_SUBMITTED', 'Nuevo artículo postulado'
    REVIEWS_COMPLETED = 'REVIEWS_COMPLETED', 'Evaluaciones completadas'
    AGENDA_PUBLISHED = 'AGENDA_PUBLISHED', 'Agenda oficial publicada'
    AGENDA_UPDATED = 'AGENDA_UPDATED', 'Agenda actualizada'


class Notification(models.Model):
    """Notificación interna (In-App) filtrada por usuario destinatario y rol activo."""
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='notifications',
        verbose_name='Destinatario',
    )
    target_role = models.CharField(
        max_length=20,
        choices=NotificationTargetRole.choices,
        verbose_name='Rol destino',
    )
    article = models.ForeignKey(
        Article,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='notifications',
        verbose_name='Artículo',
    )
    type = models.CharField(
        max_length=30,
        choices=NotificationType.choices,
        verbose_name='Tipo',
    )
    title = models.CharField(max_length=160, verbose_name='Título')
    message = models.TextField(verbose_name='Mensaje')
    is_read = models.BooleanField(default=False, verbose_name='Leída')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='Fecha de creación')

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['recipient', 'target_role', '-created_at']),
            models.Index(fields=['recipient', 'target_role', 'is_read']),
        ]
        verbose_name = 'Notificación'
        verbose_name_plural = 'Notificaciones'

    def __str__(self):
        return f"[{self.target_role}] {self.recipient.username}: {self.title}"