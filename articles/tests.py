from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from users.models import Role
from .models import Article, ArticleReview

User = get_user_model()


class ArticleListQueryCountTests(APITestCase):
    """El listado de artículos no debe hacer más consultas al tener más artículos (sin N+1)."""

    def setUp(self):
        self.role_author, _ = Role.objects.get_or_create(name='Autor')
        self.role_committee, _ = Role.objects.get_or_create(name='Miembro Comité Científico')
        self.author = User.objects.create_user(
            username='autor', email='autor@test.com', password='Password123!'
        )
        self.author.roles.add(self.role_author)
        self.evaluators = []
        for i in range(3):
            evaluator = User.objects.create_user(
                username=f'jurado{i}', email=f'jurado{i}@test.com',
                password='Password123!'
            )
            evaluator.roles.add(self.role_committee)
            self.evaluators.append(evaluator)
        # Autenticación real por JWT (así se ejercita RoleAwareJWTAuthentication)
        token = RefreshToken.for_user(self.author).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

    def _create_articles(self, count, start=0):
        for i in range(start, start + count):
            article = Article.objects.create(
                title=f'Artículo {i}', abstract='Resumen',
                thematic_line='Sistemas Inteligentes', author=self.author
            )
            for evaluator in self.evaluators:
                ArticleReview.objects.create(article=article, evaluator=evaluator)

    def _count_list_queries(self):
        with CaptureQueriesContext(connection) as ctx:
            response = self.client.get('/api/v1/articles/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return len(ctx), response.data

    def test_query_count_does_not_grow_with_articles(self):
        self._create_articles(2)
        queries_with_2, data_2 = self._count_list_queries()
        self.assertEqual(len(data_2), 2)

        self._create_articles(8, start=2)
        queries_with_10, data_10 = self._count_list_queries()
        self.assertEqual(len(data_10), 10)

        self.assertEqual(queries_with_2, queries_with_10)

    def test_author_hides_evaluator_identity_and_sees_only_own_articles(self):
        other_author = User.objects.create_user(
            username='otro_autor', email='otro_autor@test.com', password='Password123!'
        )
        other_author.roles.add(self.role_author)
        Article.objects.create(
            title='Artículo Ajeno', abstract='Resumen ajeno',
            thematic_line='Sistemas Inteligentes', author=other_author
        )

        self._create_articles(1)
        _, data = self._count_list_queries()
        # Solo visualiza su propio artículo, no el del otro autor
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]['author'], self.author.id)
        # La identidad de los jurados está oculta para el Autor
        for review in data[0]['reviews']:
            self.assertNotIn('evaluator', review)
            self.assertIsNone(review['evaluator_name'])
            self.assertIsNone(review['evaluator_avatar'])
            self.assertIsNone(review['publication_endorsed_by'])
            self.assertEqual(review['other_reviews'], [])

    def test_committee_sees_evaluator_names_and_all_articles(self):
        self._create_articles(1)
        committee_token = RefreshToken.for_user(self.evaluators[0]).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {committee_token}')
        response = self.client.get('/api/v1/articles/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        names = {review['evaluator_name'] for review in response.data[0]['reviews']}
        self.assertEqual(names, {'jurado0', 'jurado1', 'jurado2'})

    def test_committee_manual_and_assisted_evaluator_assignment(self):
        article = Article.objects.create(
            title='IA Aplicada', abstract='Resumen IA',
            thematic_line='Sistemas Inteligentes', author=self.author
        )
        committee_token = RefreshToken.for_user(self.evaluators[0]).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {committee_token}')

        # Sugerencias por temática
        suggest_res = self.client.get(f'/api/v1/articles/{article.id}/suggest-evaluators/')
        self.assertEqual(suggest_res.status_code, status.HTTP_200_OK)
        self.assertEqual(suggest_res.data['thematic_line'], 'Sistemas Inteligentes')
        self.assertEqual(len(suggest_res.data['candidates']), 3)

        # Asignación manual incluyendo autoasignación del miembro del comité
        from django.core import mail
        mail.outbox.clear()
        selected_ids = [self.evaluators[0].id, self.evaluators[1].id, self.evaluators[2].id]
        assign_res = self.client.post(
            f'/api/v1/articles/{article.id}/assign-evaluators/',
            {'evaluator_ids': selected_ids},
            format='json'
        )
        self.assertEqual(assign_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 3)
        notified_recipients = {msg.to[0] for msg in mail.outbox}
        self.assertEqual(notified_recipients, {ev.email for ev in self.evaluators})
        assigned_ids = set(article.reviews.values_list('evaluator_id', flat=True))
        self.assertEqual(assigned_ids, set(selected_ids))

        # Eliminar todos los jurados asignados y guardar cambios
        clear_res = self.client.post(
            f'/api/v1/articles/{article.id}/assign-evaluators/',
            {'evaluator_ids': []},
            format='json'
        )
        self.assertEqual(clear_res.status_code, status.HTTP_200_OK)
        self.assertEqual(article.reviews.count(), 0)
        article.refresh_from_db()
        self.assertEqual(article.status, 'POSTULADO')

    def test_committee_unassigned_full_visibility_self_assign_blind_peer_and_author_switch(self):
        # Usuario multirol (COMMITTEE + AUTHOR) sin artículos asignados inicialmente
        comm_user = User.objects.create_user(
            username='comite_sin_asignar',
            email='comite_sin_asignar@test.com',
            first_name='Clara',
            last_name='Comité',
            password='Password123!',
        )
        comm_user.roles.add(self.role_committee, self.role_author)

        active_art = Article.objects.create(
            title='Artículo Activo Ajeno',
            abstract='Resumen activo',
            thematic_line='Sistemas Inteligentes',
            author=self.author,
            is_active=True,
        )
        inactive_art = Article.objects.create(
            title='Artículo Deshabilitado',
            abstract='Resumen deshabilitado',
            thematic_line='Sistemas Inteligentes',
            author=self.author,
            is_active=False,
        )
        own_art = Article.objects.create(
            title='Artículo Propio del Comité',
            abstract='Resumen propio',
            thematic_line='Ingeniería de Software',
            author=comm_user,
            is_active=True,
        )

        # Ya hay evaluaciones completadas por 2 jurados en active_art (y comm_user se autoasignará como 3er jurado)
        r0 = ArticleReview.objects.create(
            article=active_art,
            evaluator=self.evaluators[0],
            originality_score=5,
            relevance_score=4,
            technical_quality_score=5,
            comments='Excelente aporte jurado 0',
            is_approved=True,
        )
        r1 = ArticleReview.objects.create(
            article=active_art,
            evaluator=self.evaluators[1],
            originality_score=4,
            relevance_score=4,
            technical_quality_score=4,
            comments='Buen trabajo jurado 1',
            is_approved=True,
            publication_endorsement=True,
        )

        token = RefreshToken.for_user(comm_user).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

        # 1. Como COMMITTEE sin artículos asignados: ve todos los activos y no los deshabilitados
        list_res = self.client.get('/api/v1/articles/', HTTP_X_ACTIVE_ROLE='COMMITTEE')
        self.assertEqual(list_res.status_code, status.HTTP_200_OK)
        listed_ids = {a['id'] for a in list_res.data}
        self.assertEqual(listed_ids, {active_art.id, own_art.id})
        self.assertNotIn(inactive_art.id, listed_ids)

        # Como no está asignado en active_art, puede ver las evaluaciones registradas
        active_payload = next(a for a in list_res.data if a['id'] == active_art.id)
        for rev in active_payload['reviews']:
            self.assertFalse(rev['is_hidden_until_own_vote'])
            self.assertIsNotNone(rev['comments'])

        # 2. Puede asignar 3 jurados e incluirse a sí mismo en active_art (sin conflicto y < 3 asignados)
        assign_res = self.client.post(
            f'/api/v1/articles/{active_art.id}/assign-evaluators/',
            {'evaluator_ids': [self.evaluators[0].id, self.evaluators[1].id, comm_user.id]},
            format='json',
            HTTP_X_ACTIVE_ROLE='COMMITTEE',
        )
        self.assertEqual(assign_res.status_code, status.HTTP_200_OK)
        self.assertEqual(
            set(active_art.reviews.values_list('evaluator_id', flat=True)),
            {self.evaluators[0].id, self.evaluators[1].id, comm_user.id},
        )

        # Conflicto de interés: NO puede autoasignarse en su propio artículo
        conflict_res = self.client.post(
            f'/api/v1/articles/{own_art.id}/assign-evaluators/',
            {'evaluator_ids': [self.evaluators[0].id, self.evaluators[1].id, comm_user.id]},
            format='json',
            HTTP_X_ACTIVE_ROLE='COMMITTEE',
        )
        self.assertEqual(conflict_res.status_code, status.HTTP_400_BAD_REQUEST)

        # 3. Estando asignado y SIN enviar su evaluación: no recibe notas, comentarios, veredicto ni other_reviews de pares
        blind_res = self.client.get(f'/api/v1/articles/{active_art.id}/', HTTP_X_ACTIVE_ROLE='COMMITTEE')
        self.assertEqual(blind_res.status_code, status.HTTP_200_OK)
        peer_reviews = [r for r in blind_res.data['reviews'] if r['id'] in (r0.id, r1.id)]
        self.assertEqual(len(peer_reviews), 2)
        for peer in peer_reviews:
            self.assertTrue(peer['is_hidden_until_own_vote'])
            self.assertTrue(peer['has_evaluated'])
            self.assertIsNone(peer['originality_score'])
            self.assertIsNone(peer['relevance_score'])
            self.assertIsNone(peer['technical_quality_score'])
            self.assertIsNone(peer['comments'])
            self.assertIsNone(peer['is_approved'])
            self.assertIsNone(peer['reviewed_at'])
            self.assertEqual(peer['other_reviews'], [])

        # Cuando envía su propia evaluación, ya puede ver las evaluaciones de sus pares
        own_rev = ArticleReview.objects.get(article=active_art, evaluator=comm_user)
        eval_res = self.client.post(
            f'/api/v1/reviews/{own_rev.id}/submit-evaluation/',
            {
                'originality_score': 4,
                'relevance_score': 5,
                'technical_quality_score': 4,
                'comments': 'Evaluación propia completa',
                'is_approved': True,
            },
            format='json',
            HTTP_X_ACTIVE_ROLE='COMMITTEE',
        )
        self.assertEqual(eval_res.status_code, status.HTTP_200_OK)
        unblind_res = self.client.get(f'/api/v1/articles/{active_art.id}/', HTTP_X_ACTIVE_ROLE='COMMITTEE')
        self.assertEqual(unblind_res.status_code, status.HTTP_200_OK)
        peer_after = [r for r in unblind_res.data['reviews'] if r['id'] in (r0.id, r1.id)]
        for peer in peer_after:
            self.assertFalse(peer['is_hidden_until_own_vote'])
            self.assertIsNotNone(peer['originality_score'])
            self.assertIsNotNone(peer['comments'])
            self.assertTrue(peer['is_approved'])

        # 4. Al cambiar al rol AUTHOR: solo ve sus propios artículos y no recibe identidad de jurados
        ArticleReview.objects.create(
            article=own_art,
            evaluator=self.evaluators[0],
            originality_score=5,
            relevance_score=5,
            technical_quality_score=5,
            comments='Gran artículo',
            is_approved=True,
            publication_endorsement=True,
        )
        author_res = self.client.get('/api/v1/articles/', HTTP_X_ACTIVE_ROLE='AUTHOR')
        self.assertEqual(author_res.status_code, status.HTTP_200_OK)
        self.assertEqual([a['id'] for a in author_res.data], [own_art.id])
        for rev in author_res.data[0]['reviews']:
            self.assertNotIn('evaluator', rev)
            self.assertIsNone(rev['evaluator_name'])
            self.assertIsNone(rev['evaluator_avatar'])
            self.assertIsNone(rev['publication_endorsed_by'])
            self.assertEqual(rev['other_reviews'], [])

    def test_author_create_with_keywords_pdf_coauthors_and_deadline_edit(self):
        import json
        from datetime import timedelta
        from django.utils import timezone
        from django.core.files.uploadedfile import SimpleUploadedFile
        from .models import ConferenceDeadline

        now = timezone.now()
        deadline = ConferenceDeadline.objects.create(
            submissions_deadline=now + timedelta(days=5),
            reviews_deadline=now + timedelta(days=7),
            corrections_deadline=now + timedelta(days=10),
            final_deadline=now + timedelta(days=15),
        )

        # Coautor incompleto (falta university) debe fallar con 400
        bad_res = self.client.post('/api/v1/articles/', {
            'title': 'Artículo Incompleto',
            'abstract': 'Resumen',
            'keywords': 'IA, Redes',
            'thematic_line': 'Sistemas Inteligentes',
            'coauthors': json.dumps([{'first_name': 'Ana', 'last_name': 'Ruiz', 'email': 'ana@uni.edu'}]),
        }, format='multipart')
        self.assertEqual(bad_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Creación completa con keywords, PDF inicial y coautor
        pdf_file = SimpleUploadedFile('propuesta.pdf', b'%PDF-1.4 test content', content_type='application/pdf')
        create_res = self.client.post('/api/v1/articles/', {
            'title': 'Artículo Completo',
            'abstract': 'Resumen completo',
            'keywords': 'IA, Ciencia de Datos',
            'thematic_line': 'Sistemas Inteligentes',
            'initial_pdf': pdf_file,
            'coauthors': json.dumps([{
                'first_name': 'Ana',
                'last_name': 'Ruiz',
                'email': 'ana@uni.edu',
                'university': 'Universidad Nacional',
            }]),
        }, format='multipart')
        self.assertEqual(create_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(create_res.data['keywords'], 'IA, Ciencia de Datos')
        self.assertEqual(len(create_res.data['versions']), 1)
        self.assertEqual(len(create_res.data['coauthors']), 1)
        self.assertEqual(create_res.data['coauthors'][0]['university'], 'Universidad Nacional')

        article_id = create_res.data['id']

        # Edición dentro del plazo (reemplazando PDF inicial: debe conservar solo 1 versión INICIAL)
        new_pdf = SimpleUploadedFile('propuesta_v2.pdf', b'%PDF-1.4 updated', content_type='application/pdf')
        edit_ok = self.client.patch(f'/api/v1/articles/{article_id}/', {
            'title': 'Artículo Editado',
            'keywords': 'IA, Deep Learning',
            'initial_pdf': new_pdf,
        }, format='multipart')
        self.assertEqual(edit_ok.status_code, status.HTTP_200_OK)
        self.assertEqual(edit_ok.data['title'], 'Artículo Editado')
        # Se conserva el historial completo de versiones iniciales (v1 + v2)
        self.assertEqual(len(edit_ok.data['versions']), 2)

        # Subir otro PDF inicial vía upload-version también conserva el historial (v1 + v2 + v3)
        third_pdf = SimpleUploadedFile('propuesta_v3.pdf', b'%PDF-1.4 third', content_type='application/pdf')
        upload_res = self.client.post(f'/api/v1/articles/{article_id}/upload-version/', {
            'version_type': 'INICIAL',
            'file': third_pdf,
        }, format='multipart')
        self.assertEqual(upload_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Article.objects.get(id=article_id).versions.filter(version_type='INICIAL').count(), 3)

        # Edición fuera del plazo debe bloquearse
        deadline.submissions_deadline = now - timedelta(hours=1)
        deadline.save()
        edit_blocked = self.client.patch(f'/api/v1/articles/{article_id}/', {
            'title': 'Intento Tardío',
        }, format='json')
        self.assertEqual(edit_blocked.status_code, status.HTTP_400_BAD_REQUEST)

    def test_rubric_evaluation_blind_peer_visibility_and_presentation_endorsement(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        from .models import ArticleVersion, VersionType, ArticleStatus

        article = Article.objects.create(
            title='Revisión con Rúbrica',
            abstract='Resumen detallado',
            keywords='Rúbrica, Blind',
            thematic_line='Sistemas Inteligentes',
            author=self.author,
            status=ArticleStatus.EN_REVISION,
        )
        ArticleVersion.objects.create(
            article=article,
            version_type=VersionType.INICIAL,
            file=SimpleUploadedFile('inicial.pdf', b'%PDF-1.4 init', content_type='application/pdf'),
        )
        reviews = [ArticleReview.objects.create(article=article, evaluator=ev) for ev in self.evaluators]

        # Jurado 1 vota primero
        token1 = RefreshToken.for_user(self.evaluators[1]).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token1}')
        r1 = self.client.post(f'/api/v1/reviews/{reviews[1].id}/submit-evaluation/', {
            'originality_score': 5,
            'relevance_score': 4,
            'technical_quality_score': 5,
            'comments': 'Excelente trabajo.',
            'is_approved': True,
        }, format='json')
        self.assertEqual(r1.status_code, status.HTTP_200_OK)

        # Jurado 0 aún no vota -> other_reviews debe estar oculto
        token0 = RefreshToken.for_user(self.evaluators[0]).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token0}')
        before_vote = self.client.get(f'/api/v1/reviews/{reviews[0].id}/')
        self.assertEqual(before_vote.status_code, status.HTTP_200_OK)
        self.assertEqual(before_vote.data['other_reviews'], [])

        # Aval bloqueado antes de aceptar y subir versión corregida
        locked_endorse = self.client.post(f'/api/v1/reviews/{reviews[0].id}/endorse-presentation/', {'approved': True}, format='json')
        self.assertEqual(locked_endorse.status_code, status.HTTP_400_BAD_REQUEST)

        # Jurado 0 vota -> ahora ve la evaluación de Jurado 1 y el artículo pasa a ACEPTADO (2 votos)
        r0 = self.client.post(f'/api/v1/reviews/{reviews[0].id}/submit-evaluation/', {
            'originality_score': 4,
            'relevance_score': 4,
            'technical_quality_score': 4,
            'comments': 'Buen artículo.',
            'is_approved': True,
        }, format='json')
        self.assertEqual(r0.status_code, status.HTTP_200_OK)
        self.assertEqual(len(r0.data['review']['other_reviews']), 1)
        self.assertEqual(r0.data['review']['other_reviews'][0]['originality_score'], 5)

        # Voto definitivo: no puede volver a votar
        duplicate = self.client.post(f'/api/v1/reviews/{reviews[0].id}/submit-evaluation/', {
            'originality_score': 1,
            'relevance_score': 1,
            'technical_quality_score': 1,
            'comments': 'Cambio',
            'is_approved': False,
        }, format='json')
        self.assertEqual(duplicate.status_code, status.HTTP_400_BAD_REQUEST)

        # Autor sube versión corregida -> se habilita Aval para Presentación
        ArticleVersion.objects.create(
            article=article,
            version_type=VersionType.CORREGIDA,
            file=SimpleUploadedFile('corregida.pdf', b'%PDF-1.4 corr', content_type='application/pdf'),
        )
        article.status = ArticleStatus.CORRECCION_ENTREGADA
        article.save(update_fields=['status'])

        e0 = self.client.post(f'/api/v1/reviews/{reviews[0].id}/endorse-presentation/', {'approved': True}, format='json')
        self.assertEqual(e0.status_code, status.HTTP_200_OK)
        self.assertEqual(e0.data['review']['presentation_endorsements_count'], 1)

        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token1}')
        e1 = self.client.post(f'/api/v1/reviews/{reviews[1].id}/endorse-presentation/', {'approved': True}, format='json')
        self.assertEqual(e1.status_code, status.HTTP_200_OK)
        self.assertEqual(e1.data['article_status'], ArticleStatus.CON_AVAL_PRESENTACION)

    def test_only_author_can_edit_own_article(self):
        role_admin, _ = Role.objects.get_or_create(name='Administrador del Sistema')
        admin_user = User.objects.create_user(
            username='admin_art', email='admin_art@test.com', password='Password123!'
        )
        admin_user.roles.add(role_admin)

        article = Article.objects.create(
            title='Artículo Propio',
            abstract='Resumen',
            keywords='Test',
            thematic_line='Sistemas Inteligentes',
            author=self.author,
        )

        # Admin no puede editar artículo de otro autor
        admin_token = RefreshToken.for_user(admin_user).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {admin_token}')
        res = self.client.patch(f'/api/v1/articles/{article.id}/', {'title': 'Editado por Admin'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_evaluator_assignment_rules_workload_conflict_and_preserve_evaluated(self):
        from .models import ArticleCoAuthor

        juror4 = User.objects.create_user(
            username='jurado3', email='jurado3@test.com', password='Password123!'
        )
        juror4.roles.add(self.role_committee)

        # Dar 3 artículos asignados a evaluators[2] para llenar su cupo
        for idx in range(3):
            extra = Article.objects.create(
                title=f'Extra {idx}', abstract='Abs', keywords='K',
                thematic_line='Sistemas Inteligentes', author=self.author
            )
            ArticleReview.objects.create(article=extra, evaluator=self.evaluators[2])

        target = Article.objects.create(
            title='Artículo Reglas', abstract='Abs', keywords='K',
            thematic_line='Sistemas Inteligentes', author=self.author
        )
        # evaluators[1] es coautor -> conflicto de interés
        ArticleCoAuthor.objects.create(
            article=target,
            first_name='Jurado',
            last_name='Uno',
            email=self.evaluators[1].email,
            university='Uni Test',
        )

        token = RefreshToken.for_user(self.evaluators[0]).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

        suggest = self.client.get(f'/api/v1/articles/{target.id}/suggest-evaluators/')
        self.assertEqual(suggest.status_code, status.HTTP_200_OK)
        by_id = {c['id']: c for c in suggest.data['candidates']}
        self.assertTrue(by_id[self.evaluators[1].id]['has_conflict'])
        self.assertTrue(by_id[self.evaluators[2].id]['is_full'])

        # Intentar asignar menos de 3 (sin limpiar) debe fallar
        res_two = self.client.post(
            f'/api/v1/articles/{target.id}/assign-evaluators/',
            {'evaluator_ids': [self.evaluators[0].id, juror4.id]},
            format='json'
        )
        self.assertEqual(res_two.status_code, status.HTTP_400_BAD_REQUEST)

        # Intentar asignar al coautor debe fallar
        res_conflict = self.client.post(
            f'/api/v1/articles/{target.id}/assign-evaluators/',
            {'evaluator_ids': [self.evaluators[0].id, self.evaluators[1].id, juror4.id]},
            format='json'
        )
        self.assertEqual(res_conflict.status_code, status.HTTP_400_BAD_REQUEST)

        # Intentar asignar a quien ya tiene 3/3 debe fallar
        res_full = self.client.post(
            f'/api/v1/articles/{target.id}/assign-evaluators/',
            {'evaluator_ids': [self.evaluators[0].id, self.evaluators[2].id, juror4.id]},
            format='json'
        )
        self.assertEqual(res_full.status_code, status.HTTP_400_BAD_REQUEST)

        # Si evaluators[0] ya evaluó, limpiar pendientes lo conserva
        ArticleReview.objects.create(
            article=target, evaluator=self.evaluators[0],
            comments='Bien', is_approved=True
        )
        ArticleReview.objects.create(article=target, evaluator=juror4)
        res_clear_pending = self.client.post(
            f'/api/v1/articles/{target.id}/assign-evaluators/',
            {'evaluator_ids': [self.evaluators[0].id]},
            format='json'
        )
        self.assertEqual(res_clear_pending.status_code, status.HTTP_200_OK)
        self.assertEqual(list(target.reviews.values_list('evaluator_id', flat=True)), [self.evaluators[0].id])

    def test_copyright_template_final_delivery_and_single_publication_endorsement(self):
        from datetime import timedelta
        from django.utils import timezone
        from django.core.files.uploadedfile import SimpleUploadedFile
        from .models import ArticleVersion, VersionType, ArticleStatus

        now = timezone.now()
        # Comité/Admin configura fechas límite y plantilla de copyright
        committee_token = RefreshToken.for_user(self.evaluators[0]).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {committee_token}')
        tpl_pdf = SimpleUploadedFile('plantilla_copyright.pdf', b'%PDF-1.4 template', content_type='application/pdf')
        dl_res = self.client.post('/api/v1/deadlines/', {
            'submissions_deadline': (now + timedelta(days=5)).isoformat(),
            'reviews_deadline': (now + timedelta(days=7)).isoformat(),
            'corrections_deadline': (now + timedelta(days=10)).isoformat(),
            'final_deadline': (now + timedelta(days=15)).isoformat(),
            'copyright_template': tpl_pdf,
        }, format='multipart')
        self.assertIn(dl_res.status_code, (status.HTTP_200_OK, status.HTTP_201_CREATED))

        # Autor descarga la plantilla oficial y sube versión FINAL + copyright
        author_token = RefreshToken.for_user(self.author).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {author_token}')
        tpl_dl = self.client.get('/api/v1/deadlines/copyright-template/')
        self.assertEqual(tpl_dl.status_code, status.HTTP_200_OK)

        article = Article.objects.create(
            title='Artículo Final', abstract='Abs', keywords='Final',
            thematic_line='Sistemas Inteligentes', author=self.author,
            status=ArticleStatus.CON_AVAL_PRESENTACION,
        )
        ArticleVersion.objects.create(
            article=article, version_type=VersionType.INICIAL,
            file=SimpleUploadedFile('v1.pdf', b'%PDF-1.4 v1', content_type='application/pdf'),
        )
        ArticleVersion.objects.create(
            article=article, version_type=VersionType.CORREGIDA,
            file=SimpleUploadedFile('v2.pdf', b'%PDF-1.4 v2', content_type='application/pdf'),
        )
        review = ArticleReview.objects.create(
            article=article, evaluator=self.evaluators[0],
            comments='Ok', is_approved=True, presentation_endorsement=True,
        )

        # Antes de subir FINAL, endorse-publication debe fallar (400)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {committee_token}')
        premature = self.client.post(f'/api/v1/reviews/{review.id}/endorse-publication/')
        self.assertEqual(premature.status_code, status.HTTP_400_BAD_REQUEST)

        # Autor sube versión FINAL + copyright firmado
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {author_token}')
        final_res = self.client.post(f'/api/v1/articles/{article.id}/upload-version/', {
            'version_type': 'FINAL',
            'file': SimpleUploadedFile('v3_final.pdf', b'%PDF-1.4 v3', content_type='application/pdf'),
            'copyright_file': SimpleUploadedFile('copyright_firmado.pdf', b'%PDF-1.4 copy', content_type='application/pdf'),
        }, format='multipart')
        self.assertEqual(final_res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(article.versions.count(), 3)

        # 1 solo miembro del comité emite el aval de publicación -> CON_AVAL_PUBLICACION
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {committee_token}')
        pub_res = self.client.post(f'/api/v1/reviews/{review.id}/endorse-publication/')
        self.assertEqual(pub_res.status_code, status.HTTP_200_OK)
        self.assertEqual(pub_res.data['article_status'], ArticleStatus.CON_AVAL_PUBLICACION)
        self.assertEqual(pub_res.data['review']['publication_endorsed_by'], 'jurado0')

    def test_authenticated_request_loads_role_without_extra_query(self):
        """Autenticar y evaluar permisos no debe requerir una consulta aparte para el rol."""
        self._create_articles(1)
        with CaptureQueriesContext(connection) as ctx:
            self.client.get('/api/v1/articles/')
        role_queries = [q for q in ctx.captured_queries if 'users_role' in q['sql'] and 'JOIN' not in q['sql']]
        self.assertEqual(role_queries, [])


class AgendaModuleTests(APITestCase):
    """Pruebas de reglas de negocio del Módulo de Agenda: horarios, salas, cruces, autogeneración, publicación y baja por deshabilitación."""

    def setUp(self):
        self.role_author, _ = Role.objects.get_or_create(name='Autor')
        self.role_committee, _ = Role.objects.get_or_create(name='Miembro Comité Científico')

        self.author1 = User.objects.create_user(
            username='autor_ag1', email='autor_ag1@test.com',
            first_name='Carlos', last_name='Pérez', password='Password123!'
        )
        self.author1.roles.add(self.role_author)

        self.author2 = User.objects.create_user(
            username='autor_ag2', email='autor_ag2@test.com',
            first_name='Laura', last_name='Gómez', password='Password123!'
        )
        self.author2.roles.add(self.role_author)

        self.committee = User.objects.create_user(
            username='comite_ag', email='comite_ag@test.com',
            first_name='Marta', last_name='Comité', password='Password123!'
        )
        self.committee.roles.add(self.role_committee)

        token = RefreshToken.for_user(self.committee).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

        # Configurar horario global de conferencia (2026-12-07 a 2026-12-11)
        cfg_res = self.client.post('/api/v1/agenda/config/', {
            'start_date': '2026-12-07',
            'end_date': '2026-12-11',
            'daily_start_time': '08:00',
            'daily_end_time': '18:00',
            'lunch_start_time': '12:00',
            'lunch_end_time': '14:00',
            'presentation_duration_minutes': 45,
        }, format='json')
        self.assertIn(cfg_res.status_code, (status.HTTP_200_OK, status.HTTP_201_CREATED))

        r1 = self.client.post('/api/v1/agenda/rooms/', {'name': 'Sala A', 'capacity': 80, 'is_active': True}, format='json')
        r2 = self.client.post('/api/v1/agenda/rooms/', {'name': 'Sala B', 'capacity': 60, 'is_active': True}, format='json')
        self.assertEqual(r1.status_code, status.HTTP_201_CREATED)
        self.assertEqual(r2.status_code, status.HTTP_201_CREATED)
        self.room_a_id = r1.data['id']
        self.room_b_id = r2.data['id']

    def test_session_and_slot_business_rules_and_validations(self):
        from .models import ArticleStatus

        # 1. No permitir sesión que cruce el horario de almuerzo (12:00 - 14:00)
        lunch_sess = self.client.post('/api/v1/agenda/sessions/', {
            'title': 'Sesión en Almuerzo',
            'thematic_line': 'Sistemas Inteligentes',
            'room': self.room_a_id,
            'date': '2026-12-07',
            'start_time': '11:30',
            'end_time': '13:00',
        }, format='json')
        self.assertEqual(lunch_sess.status_code, status.HTTP_400_BAD_REQUEST)

        # 2. No permitir sesión fuera de la jornada diaria (08:00 - 18:00)
        outside_sess = self.client.post('/api/v1/agenda/sessions/', {
            'title': 'Sesión Nocturna',
            'thematic_line': 'Sistemas Inteligentes',
            'room': self.room_a_id,
            'date': '2026-12-07',
            'start_time': '17:00',
            'end_time': '19:00',
        }, format='json')
        self.assertEqual(outside_sess.status_code, status.HTTP_400_BAD_REQUEST)

        # 3. Crear sesión válida en Sala A (08:00 - 11:00)
        s_a = self.client.post('/api/v1/agenda/sessions/', {
            'title': 'Sesión IA Mañana',
            'thematic_line': 'Sistemas Inteligentes',
            'room': self.room_a_id,
            'date': '2026-12-07',
            'start_time': '08:00',
            'end_time': '11:00',
        }, format='json')
        self.assertEqual(s_a.status_code, status.HTTP_201_CREATED)
        session_a_id = s_a.data['id']

        # 4. No permitir cruce de horario en la misma sala
        overlap_sess = self.client.post('/api/v1/agenda/sessions/', {
            'title': 'Sesión Solapada Sala A',
            'thematic_line': 'Sistemas de software',
            'room': self.room_a_id,
            'date': '2026-12-07',
            'start_time': '10:00',
            'end_time': '11:30',
        }, format='json')
        self.assertEqual(overlap_sess.status_code, status.HTTP_400_BAD_REQUEST)

        # 5. Crear sesión en paralelo en Sala B (08:00 - 11:00) de otra línea temática
        s_b = self.client.post('/api/v1/agenda/sessions/', {
            'title': 'Sesión Software Mañana',
            'thematic_line': 'Sistemas de software',
            'room': self.room_b_id,
            'date': '2026-12-07',
            'start_time': '08:00',
            'end_time': '11:00',
        }, format='json')
        self.assertEqual(s_b.status_code, status.HTTP_201_CREATED)
        session_b_id = s_b.data['id']

        # 6. No permitir programar artículo sin aval (ej. POSTULADO)
        art_unendorsed = Article.objects.create(
            title='Artículo Sin Aval',
            abstract='Resumen',
            thematic_line='Sistemas Inteligentes',
            author=self.author1,
            status=ArticleStatus.POSTULADO,
        )
        bad_status_slot = self.client.post('/api/v1/agenda/slots/', {
            'session': session_a_id,
            'article': art_unendorsed.id,
            'presenter': 'Carlos Pérez',
            'start_time': '08:00',
            'end_time': '08:45',
        }, format='json')
        self.assertEqual(bad_status_slot.status_code, status.HTTP_400_BAD_REQUEST)

        # 7. No permitir artículo cuya línea temática no coincida con la de la sesión
        art_software = Article.objects.create(
            title='Arquitectura Microservicios',
            abstract='Resumen',
            thematic_line='Sistemas de software',
            author=self.author1,
            status=ArticleStatus.CON_AVAL_PRESENTACION,
        )
        mismatch_slot = self.client.post('/api/v1/agenda/slots/', {
            'session': session_a_id,  # Sesión de Sistemas Inteligentes
            'article': art_software.id,
            'presenter': 'Carlos Pérez',
            'start_time': '08:00',
            'end_time': '08:45',
        }, format='json')
        self.assertEqual(mismatch_slot.status_code, status.HTTP_400_BAD_REQUEST)

        # 8. Programar artículo válido en Sala A (08:00 - 08:45)
        art_ia1 = Article.objects.create(
            title='Redes Neuronales Profundas',
            abstract='Resumen',
            thematic_line='Sistemas Inteligentes',
            author=self.author1,
            status=ArticleStatus.CON_AVAL_PRESENTACION,
        )
        ok_slot1 = self.client.post('/api/v1/agenda/slots/', {
            'session': session_a_id,
            'article': art_ia1.id,
            'presenter': 'Carlos Pérez',
            'start_time': '08:00',
            'end_time': '08:45',
        }, format='json')
        self.assertEqual(ok_slot1.status_code, status.HTTP_201_CREATED)

        # 9. No permitir cruce de horario en la misma sala
        art_ia2 = Article.objects.create(
            title='Visión por Computador',
            abstract='Resumen',
            thematic_line='Sistemas Inteligentes',
            author=self.author2,
            status=ArticleStatus.FINAL_ENTREGADO,
        )
        same_room_conflict = self.client.post('/api/v1/agenda/slots/', {
            'session': session_a_id,
            'article': art_ia2.id,
            'presenter': 'Laura Gómez',
            'start_time': '08:30',
            'end_time': '09:15',
        }, format='json')
        self.assertEqual(same_room_conflict.status_code, status.HTTP_400_BAD_REQUEST)

        # 10. No permitir que el mismo autor/ponente (author1) esté programado en Sala B a la misma hora (08:00 - 08:45)
        author_conflict = self.client.post('/api/v1/agenda/slots/', {
            'session': session_b_id,
            'article': art_software.id,  # también de author1
            'presenter': 'Carlos Pérez',
            'start_time': '08:00',
            'end_time': '08:45',
        }, format='json')
        self.assertEqual(author_conflict.status_code, status.HTTP_400_BAD_REQUEST)

        # 11. Programar en horario sin cruce (09:00 - 09:45) en Sala B sí debe permitirse
        ok_slot2 = self.client.post('/api/v1/agenda/slots/', {
            'session': session_b_id,
            'article': art_software.id,
            'presenter': 'Carlos Pérez',
            'start_time': '09:00',
            'end_time': '09:45',
        }, format='json')
        self.assertEqual(ok_slot2.status_code, status.HTTP_201_CREATED)

    def test_auto_generate_publish_notifications_and_disable_article_removes_slot(self):
        from django.core import mail
        from .models import ArticleStatus, AgendaSlot

        art1 = Article.objects.create(
            title='IA Generativa en Educación',
            abstract='Resumen',
            thematic_line='Sistemas Inteligentes',
            author=self.author1,
            status=ArticleStatus.CON_AVAL_PRESENTACION,
        )
        art2 = Article.objects.create(
            title='DevOps y Entrega Continua',
            abstract='Resumen',
            thematic_line='Software en la práctica',
            author=self.author2,
            status=ArticleStatus.CON_AVAL_PUBLICACION,
        )

        # 1. Sugerir Agenda Automática (genera propuesta en BORRADOR)
        gen_res = self.client.post('/api/v1/agenda/auto-generate/')
        self.assertEqual(gen_res.status_code, status.HTTP_200_OK)
        self.assertEqual(gen_res.data['details']['scheduled_count'], 2)
        self.assertEqual(AgendaSlot.objects.count(), 2)

        # 2. Mientras está en BORRADOR, el rol Autor ve config en BORRADOR y sessions vacío
        author_token = RefreshToken.for_user(self.author1).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {author_token}')
        draft_overview = self.client.get('/api/v1/agenda/overview/')
        self.assertEqual(draft_overview.status_code, status.HTTP_200_OK)
        self.assertEqual(draft_overview.data['config']['agenda_status'], 'BORRADOR')
        self.assertEqual(draft_overview.data['sessions'], [])

        # 3. Comité publica la agenda -> cambia a PUBLICADA y envía correos a autores programados
        committee_token = RefreshToken.for_user(self.committee).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {committee_token}')
        mail.outbox.clear()

        pub_res = self.client.post('/api/v1/agenda/publish/')
        self.assertEqual(pub_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 2)

        # 4. Si se edita un slot cuando la agenda ya está PUBLICADA, notifica al autor afectado
        slot1 = AgendaSlot.objects.get(article=art1)
        mail.outbox.clear()
        edit_slot_res = self.client.patch(f'/api/v1/agenda/slots/{slot1.id}/', {
            'presenter': 'Dr. Carlos Pérez',
        }, format='json')
        self.assertEqual(edit_slot_res.status_code, status.HTTP_200_OK)
        self.assertEqual(edit_slot_res.data['notifications_sent'], 1)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [self.author1.email])

        # 5. Deshabilitar un artículo programado elimina automáticamente su AgendaSlot
        disable_res = self.client.post(f'/api/v1/articles/{art1.id}/disable/', {
            'is_active': False,
            'deactivation_reason': 'Incumplimiento de formato',
        }, format='json')
        self.assertEqual(disable_res.status_code, status.HTTP_200_OK)
        self.assertTrue(disable_res.data['removed_from_agenda'])
        self.assertFalse(AgendaSlot.objects.filter(article=art1).exists())
        self.assertEqual(AgendaSlot.objects.count(), 1)


class DashboardSummaryTests(APITestCase):
    """
    Pruebas para GET /api/v1/dashboard/summary/ verificando filtrado por rol activo:
    - ADMINISTRADOR / COMITE_CIENTIFICO: 5 KPIs y datos para 4 gráficos.
    - AUTOR: filtrado estricto (autor o coautor), sin identidad de jurados, KPIs personales,
      gráfico de distribución de estados propios y fechas límite vigentes.
    """

    def setUp(self):
        from datetime import date, time, timedelta
        from django.utils import timezone
        from .models import (
            ArticleStatus, ArticleCoAuthor, ConferenceDeadline,
            ConferenceScheduleConfig, Room, AgendaSession, AgendaSlot, AgendaStatus
        )

        self.role_admin, _ = Role.objects.get_or_create(name='Administrador del Sistema')
        self.role_committee, _ = Role.objects.get_or_create(name='Miembro Comité Científico')
        self.role_author, _ = Role.objects.get_or_create(name='Autor')

        self.admin_user = User.objects.create_user(
            username='admin_dash', email='admin_dash@test.com',
            first_name='Admin', last_name='General', password='Password123!'
        )
        self.admin_user.roles.add(self.role_admin)

        self.committee1 = User.objects.create_user(
            username='jurado_d1', email='jurado_d1@test.com',
            first_name='Elena', last_name='Jurado', password='Password123!'
        )
        self.committee1.roles.add(self.role_committee)

        self.committee2 = User.objects.create_user(
            username='jurado_d2', email='jurado_d2@test.com',
            first_name='Roberto', last_name='Evaluador', password='Password123!'
        )
        self.committee2.roles.add(self.role_committee)

        self.author1 = User.objects.create_user(
            username='autor_d1', email='autor_d1@test.com',
            first_name='Sofía', last_name='Autora', password='Password123!'
        )
        self.author1.roles.add(self.role_author)

        self.author2 = User.objects.create_user(
            username='autor_d2', email='autor_d2@test.com',
            first_name='Pedro', last_name='Otro', password='Password123!'
        )
        self.author2.roles.add(self.role_author)

        # Artículos de author1 (2 propios + 1 como coautor en artículo de author2)
        self.art_postulado = Article.objects.create(
            title='Art Postulado A1', abstract='Abs',
            thematic_line='Sistemas Inteligentes', author=self.author1,
            status=ArticleStatus.POSTULADO,
        )
        self.art_aval_pres = Article.objects.create(
            title='Art Aval Pres A1', abstract='Abs',
            thematic_line='Sistemas de software', author=self.author1,
            status=ArticleStatus.CON_AVAL_PRESENTACION,
        )
        self.art_coauthored = Article.objects.create(
            title='Art Coautoría A2-A1', abstract='Abs',
            thematic_line='Educación en informática', author=self.author2,
            status=ArticleStatus.CON_AVAL_PUBLICACION,
        )
        ArticleCoAuthor.objects.create(
            article=self.art_coauthored,
            first_name='Sofía', last_name='Autora',
            email=self.author1.email, university='Uni Test',
        )

        # Artículo exclusivo de author2 (RECHAZADO) -> author1 NO debe verlo en sus métricas
        self.art_rejected_other = Article.objects.create(
            title='Art Rechazado A2', abstract='Abs',
            thematic_line='Sistemas Inteligentes', author=self.author2,
            status=ArticleStatus.RECHAZADO,
        )

        # Artículo deshabilitado -> no debe contarse en ningún dashboard
        Article.objects.create(
            title='Art Deshabilitado', abstract='Abs',
            thematic_line='Sistemas Inteligentes', author=self.author1,
            status=ArticleStatus.POSTULADO, is_active=False,
        )

        # Revisiones:
        # committee1: 2 asignadas, 2 completadas (sobre artículos de author1/coauthored)
        ArticleReview.objects.create(
            article=self.art_aval_pres, evaluator=self.committee1,
            originality_score=5, relevance_score=5, technical_quality_score=5,
            comments='Excelente', is_approved=True, presentation_endorsement=True,
        )
        ArticleReview.objects.create(
            article=self.art_coauthored, evaluator=self.committee1,
            originality_score=4, relevance_score=4, technical_quality_score=4,
            comments='Muy bien', is_approved=True, publication_endorsement=True,
        )
        # committee2: 2 asignadas (1 completada en art_rejected_other, 1 pendiente en art_postulado)
        ArticleReview.objects.create(
            article=self.art_rejected_other, evaluator=self.committee2,
            originality_score=2, relevance_score=2, technical_quality_score=2,
            comments='Insuficiente', is_approved=False,
        )
        ArticleReview.objects.create(
            article=self.art_postulado, evaluator=self.committee2,
            is_approved=None,
        )

        # Fechas límite y agenda
        now = timezone.now()
        ConferenceDeadline.objects.create(
            submissions_deadline=now + timedelta(days=3),
            reviews_deadline=now + timedelta(days=6),
            corrections_deadline=now + timedelta(days=9),
            final_deadline=now + timedelta(days=12),
        )
        ConferenceScheduleConfig.objects.create(
            start_date=date(2026, 12, 7),
            end_date=date(2026, 12, 11),
            daily_start_time=time(8, 0),
            daily_end_time=time(18, 0),
            lunch_start_time=time(12, 0),
            lunch_end_time=time(14, 0),
            presentation_duration_minutes=45,
            agenda_status=AgendaStatus.PUBLICADA,
        )
        room_a = Room.objects.create(name='Auditorio Central', capacity=100, is_active=True)
        sess = AgendaSession.objects.create(
            title='Sesión Software #1',
            thematic_line='Sistemas de software',
            room=room_a,
            date=date(2026, 12, 7),
            start_time=time(8, 0),
            end_time=time(10, 0),
        )
        AgendaSlot.objects.create(
            session=sess,
            article=self.art_aval_pres,
            presenter='Sofía Autora',
            start_time=time(8, 0),
            end_time=time(8, 45),
            order=1,
        )

    def test_admin_and_committee_dashboard_summary_kpis_and_four_charts(self):
        token = RefreshToken.for_user(self.committee1).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

        res = self.client.get('/api/v1/dashboard/summary/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data['role_view'], 'ADMIN_COMMITTEE')
        self.assertEqual(res.data['active_role'], 'COMITE_CIENTIFICO')

        kpis = res.data['kpis']
        # 4 artículos activos: 1 POSTULADO, 1 CON_AVAL_PRESENTACION, 1 CON_AVAL_PUBLICACION, 1 RECHAZADO
        self.assertEqual(kpis['total_articles'], 4)
        # Evaluados: 2 aceptados (CON_AVAL_PRESENTACION, CON_AVAL_PUBLICACION) y 1 rechazado = 3 -> 66.7%
        self.assertEqual(kpis['evaluated_articles'], 3)
        self.assertEqual(kpis['accepted_articles'], 2)
        self.assertEqual(kpis['rejected_articles'], 1)
        self.assertAlmostEqual(kpis['acceptance_rate'], 66.7, places=1)
        # Revisiones: 3 completadas de 4 asignadas
        self.assertEqual(kpis['completed_reviews'], 3)
        self.assertEqual(kpis['assigned_reviews'], 4)
        # Artículos con aval: 1 presentación + 1 publicación = 2
        self.assertEqual(kpis['endorsed_articles'], 2)
        self.assertEqual(kpis['presentation_endorsed_articles'], 1)
        self.assertEqual(kpis['publication_endorsed_articles'], 1)
        # Jurados activos del comité: 2
        self.assertEqual(kpis['active_committee_members'], 2)

        charts = res.data['charts']
        # Gráfico 1: por estado
        status_map = {item['status']: item['count'] for item in charts['articles_by_status']}
        self.assertEqual(status_map['POSTULADO'], 1)
        self.assertEqual(status_map['CON_AVAL_PRESENTACION'], 1)
        self.assertEqual(status_map['CON_AVAL_PUBLICACION'], 1)
        self.assertEqual(status_map['RECHAZADO'], 1)
        self.assertEqual(status_map['EN_REVISION'], 0)

        # Gráfico 2: por línea temática
        theme_map = {item['thematic_line']: item['count'] for item in charts['articles_by_thematic_line']}
        self.assertEqual(theme_map['Sistemas Inteligentes'], 2)
        self.assertEqual(theme_map['Sistemas de software'], 1)
        self.assertEqual(theme_map['Educación en informática'], 1)

        # Gráfico 3: carga de evaluaciones por miembro del comité (sobre máx 3)
        workload_by_user = {w['username']: w for w in charts['committee_workload']}
        self.assertEqual(workload_by_user['jurado_d1']['assigned'], 2)
        self.assertEqual(workload_by_user['jurado_d1']['completed'], 2)
        self.assertEqual(workload_by_user['jurado_d1']['max_limit'], 3)
        self.assertEqual(workload_by_user['jurado_d2']['assigned'], 2)
        self.assertEqual(workload_by_user['jurado_d2']['completed'], 1)

        # Gráfico 4: ponencias programadas por sala y día
        agenda_chart = charts['agenda_presentations']
        self.assertEqual(agenda_chart['total_scheduled'], 1)
        self.assertEqual(agenda_chart['by_room'][0]['room'], 'Auditorio Central')
        self.assertEqual(agenda_chart['by_room'][0]['count'], 1)

        # Fechas límite también presentes en vista Admin/Comité para la tira compacta
        self.assertIn('deadlines', res.data)
        self.assertTrue(res.data['deadlines']['has_deadlines'])

        # Si dos jurados comparten exactamente el mismo nombre y apellido, se diferencian con (@username)
        dup_juror = User.objects.create_user(
            username='elena_dup', email='elena_dup@test.com',
            first_name='Elena', last_name='Jurado', password='Password123!'
        )
        dup_juror.roles.add(self.role_committee)
        res_dup = self.client.get('/api/v1/dashboard/summary/')
        workload_names = {w['username']: w['name'] for w in res_dup.data['charts']['committee_workload']}
        self.assertEqual(workload_names['jurado_d1'], 'Elena Jurado (@jurado_d1)')
        self.assertEqual(workload_names['elena_dup'], 'Elena Jurado (@elena_dup)')

    def test_author_dashboard_filters_strictly_and_hides_evaluator_identity(self):
        import json
        token = RefreshToken.for_user(self.author1).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

        # Incluso si un Autor intenta pedir ?role=ADMINISTRADOR, el servidor mantiene vista AUTOR
        res = self.client.get('/api/v1/dashboard/summary/?role=ADMINISTRADOR')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data['role_view'], 'AUTOR')
        self.assertEqual(res.data['active_role'], 'AUTOR')

        kpis = res.data['kpis']
        # author1 tiene 3 artículos activos (2 propios + 1 como coautora); no incluye el rechazado de author2
        self.assertEqual(kpis['total_articles'], 3)
        self.assertEqual(kpis['endorsed_articles'], 2)
        self.assertEqual(kpis['reviews_received'], 2)

        status_map = {item['status']: item['count'] for item in res.data['charts']['articles_by_status']}
        self.assertEqual(status_map['POSTULADO'], 1)
        self.assertEqual(status_map['CON_AVAL_PRESENTACION'], 1)
        self.assertEqual(status_map['CON_AVAL_PUBLICACION'], 1)
        self.assertEqual(status_map['RECHAZADO'], 0)

        # Verificar fechas límite vigentes
        deadlines = res.data['deadlines']
        self.assertTrue(deadlines['has_deadlines'])
        self.assertIsNotNone(deadlines['submissions_deadline'])
        self.assertIsNotNone(deadlines['corrections_deadline'])
        self.assertIsNotNone(deadlines['final_deadline'])
        self.assertEqual(deadlines['conference_start_date'], '2026-12-07')
        self.assertEqual(deadlines['conference_end_date'], '2026-12-11')

        # Garantizar que ningún nombre ni username de jurado aparezca en la respuesta del Autor
        serialized_payload = json.dumps(res.data)
        self.assertNotIn('jurado_d1', serialized_payload)
        self.assertNotIn('jurado_d2', serialized_payload)
        self.assertNotIn('Elena Jurado', serialized_payload)
        self.assertNotIn('Roberto Evaluador', serialized_payload)
        self.assertNotIn('committee_workload', res.data['charts'])

    def test_multi_role_user_switches_dashboard_by_active_role(self):
        # committee1 también tiene el rol de Autor
        self.committee1.roles.add(self.role_author)
        token = RefreshToken.for_user(self.committee1).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

        # Como Comité Científico
        res_comm = self.client.get('/api/v1/dashboard/summary/?role=Miembro Comité Científico')
        self.assertEqual(res_comm.status_code, status.HTTP_200_OK)
        self.assertEqual(res_comm.data['role_view'], 'ADMIN_COMMITTEE')

        # Como Autor (vía header X-Active-Role)
        res_auth = self.client.get('/api/v1/dashboard/summary/', HTTP_X_ACTIVE_ROLE='Autor')
        self.assertEqual(res_auth.status_code, status.HTTP_200_OK)
        self.assertEqual(res_auth.data['role_view'], 'AUTOR')
        self.assertEqual(res_auth.data['kpis']['total_articles'], 0)

    def test_multi_role_user_switches_articles_and_reviews_by_active_role(self):
        from .models import ArticleStatus

        # Usuario con los 3 roles acumulados en BD
        self.committee1.roles.add(self.role_admin, self.role_author)
        own_art = Article.objects.create(
            title='Artículo Propio Multirol', abstract='Abs',
            thematic_line='Sistemas Inteligentes', author=self.committee1,
            status=ArticleStatus.POSTULADO,
        )
        token = RefreshToken.for_user(self.committee1).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

        # 1. Como ADMIN -> ve todos los 5 artículos activos de la conferencia
        res_admin_art = self.client.get('/api/v1/articles/', HTTP_X_ACTIVE_ROLE='ADMIN')
        self.assertEqual(res_admin_art.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res_admin_art.data), 5)

        # 2. Como COMMITTEE -> ve todos los 5 artículos activos de la conferencia,
        # pero en /reviews/ solo ve los 2 artículos donde es evaluador asignado
        res_comm_art = self.client.get('/api/v1/articles/', HTTP_X_ACTIVE_ROLE='COMMITTEE')
        self.assertEqual(res_comm_art.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res_comm_art.data), 5)
        res_comm_rev = self.client.get('/api/v1/reviews/', HTTP_X_ACTIVE_ROLE='COMMITTEE')
        self.assertEqual(res_comm_rev.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res_comm_rev.data), 2)

        # 3. Como AUTHOR -> ve únicamente su propio artículo, sin identidad de jurados, y 0 revisiones
        res_auth_art = self.client.get('/api/v1/articles/', HTTP_X_ACTIVE_ROLE='AUTHOR')
        self.assertEqual(res_auth_art.status_code, status.HTTP_200_OK)
        self.assertEqual([a['id'] for a in res_auth_art.data], [own_art.id])

        res_auth_rev = self.client.get('/api/v1/reviews/', HTTP_X_ACTIVE_ROLE='AUTHOR')
        self.assertEqual(res_auth_rev.status_code, status.HTTP_200_OK)
        self.assertEqual(res_auth_rev.data, [])

        # Verifica que un Autor puro no puede escalar a ADMIN vía header X-Active-Role
        author_token = RefreshToken.for_user(self.author1).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {author_token}')
        res_spoof = self.client.get('/api/v1/articles/', HTTP_X_ACTIVE_ROLE='ADMIN')
        self.assertEqual(res_spoof.status_code, status.HTTP_200_OK)
        self.assertEqual(
            {a['id'] for a in res_spoof.data},
            {self.art_postulado.id, self.art_aval_pres.id, self.art_coauthored.id},
        )
        # Identidad de jurados oculta para Autor
        for art in res_spoof.data:
            for rev in art['reviews']:
                self.assertIsNone(rev['evaluator_name'])
                self.assertIsNone(rev['evaluator_avatar'])
                self.assertIsNone(rev['publication_endorsed_by'])
                self.assertEqual(rev['other_reviews'], [])
                self.assertNotIn('evaluator', rev)


class ReviewRemindersTests(APITestCase):
    """HU-31: Recordatorios a los evaluadores con evaluaciones pendientes."""

    def setUp(self):
        from datetime import timedelta
        from django.utils import timezone
        from .models import ConferenceDeadline

        self.role_admin, _ = Role.objects.get_or_create(name='Administrador del Sistema')
        self.role_author, _ = Role.objects.get_or_create(name='Autor')
        self.role_committee, _ = Role.objects.get_or_create(name='Miembro Comité Científico')

        self.admin = User.objects.create_user(
            username='admin_hu31', email='admin_hu31@test.com', password='Password123!'
        )
        self.admin.roles.add(self.role_admin)

        self.author = User.objects.create_user(
            username='autor_hu31', email='autor_hu31@test.com', password='Password123!'
        )
        self.author.roles.add(self.role_author)

        self.committee = User.objects.create_user(
            username='comite_hu31', email='comite_hu31@test.com', password='Password123!'
        )
        self.committee.roles.add(self.role_committee)

        # Jurado A: tiene 2 evaluaciones pendientes
        self.pending_a = User.objects.create_user(
            username='jurado_a', email='jurado_a@test.com', password='Password123!', first_name='Ana'
        )
        # Jurado B: tiene 1 pendiente
        self.pending_b = User.objects.create_user(
            username='jurado_b', email='jurado_b@test.com', password='Password123!'
        )
        # Jurado C: ya entregó su evaluación -> NO debe recibir correo
        self.done_c = User.objects.create_user(
            username='jurado_c', email='jurado_c@test.com', password='Password123!'
        )
        for user in (self.pending_a, self.pending_b, self.done_c):
            user.roles.add(self.role_committee)

        self.article_1 = Article.objects.create(
            title='Artículo Uno', abstract='Resumen', thematic_line='Sistemas Inteligentes',
            author=self.author
        )
        self.article_2 = Article.objects.create(
            title='Artículo Dos', abstract='Resumen', thematic_line='Sistemas Inteligentes',
            author=self.author
        )
        ArticleReview.objects.create(article=self.article_1, evaluator=self.pending_a)
        ArticleReview.objects.create(article=self.article_2, evaluator=self.pending_a)
        ArticleReview.objects.create(article=self.article_1, evaluator=self.pending_b)
        ArticleReview.objects.create(
            article=self.article_1, evaluator=self.done_c, is_approved=True,
            comments='Buen trabajo', reviewed_at=timezone.now()
        )

        now = timezone.now()
        self.deadline = ConferenceDeadline.objects.create(
            submissions_deadline=now - timedelta(days=5),
            reviews_deadline=now + timedelta(days=3),
            corrections_deadline=now + timedelta(days=10),
            final_deadline=now + timedelta(days=20),
        )

    def _login(self, user):
        token = RefreshToken.for_user(user).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

    def test_preview_lists_only_evaluators_with_pending_reviews(self):
        self._login(self.admin)
        response = self.client.get('/api/v1/reviews/pending-reminders/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data['can_send'])
        self.assertIsNotNone(response.data['reviews_deadline'])
        emails = {e['email'] for e in response.data['evaluators']}
        self.assertEqual(emails, {'jurado_a@test.com', 'jurado_b@test.com'})
        self.assertEqual(response.data['total_pending_reviews'], 3)

    def test_selective_evaluator_ids_sends_only_to_selected(self):
        from django.core import mail
        self._login(self.admin)

        # Enviar vacío [] debe fallar con 400
        empty_res = self.client.post(
            '/api/v1/reviews/send-reminders/',
            {'evaluator_ids': []},
            format='json',
        )
        self.assertEqual(empty_res.status_code, status.HTTP_400_BAD_REQUEST)

        # Enviar solo al jurado_a -> jurado_b no debe recibir correo
        res = self.client.post(
            '/api/v1/reviews/send-reminders/',
            {'evaluator_ids': [self.pending_a.id]},
            format='json',
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data['sent'], 1)
        self.assertEqual([m.to[0] for m in mail.outbox], ['jurado_a@test.com'])

    def test_sends_one_email_per_pending_evaluator_and_not_to_who_already_delivered(self):
        from django.core import mail
        self._login(self.admin)
        response = self.client.post('/api/v1/reviews/send-reminders/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['sent'], 2)
        self.assertEqual(len(mail.outbox), 2)

        recipients = [m.to[0] for m in mail.outbox]
        self.assertIn('jurado_a@test.com', recipients)
        self.assertIn('jurado_b@test.com', recipients)
        self.assertNotIn('jurado_c@test.com', recipients)

        # El correo del jurado A lista sus dos artículos pendientes y la fecha límite
        mail_a = next(m for m in mail.outbox if m.to[0] == 'jurado_a@test.com')
        self.assertIn('Artículo Uno', mail_a.body)
        self.assertIn('Artículo Dos', mail_a.body)
        self.assertIn('Fecha límite de revisión', mail_a.body)
        self.assertIn('2 evaluación(es)', mail_a.subject)

    def test_disabled_articles_are_not_reminded(self):
        from django.core import mail
        self.article_1.is_active = False
        self.article_1.save()
        self._login(self.admin)
        response = self.client.post('/api/v1/reviews/send-reminders/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        # Solo queda pendiente el Artículo Dos del jurado A
        self.assertEqual([m.to[0] for m in mail.outbox], ['jurado_a@test.com'])
        self.assertNotIn('Artículo Uno', mail.outbox[0].body)

    def test_no_reminders_after_reviews_deadline(self):
        from datetime import timedelta
        from django.core import mail
        from django.utils import timezone
        self.deadline.reviews_deadline = timezone.now() - timedelta(hours=1)
        self.deadline.save()
        self._login(self.admin)
        response = self.client.post('/api/v1/reviews/send-reminders/')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(len(mail.outbox), 0)

    def test_nothing_sent_when_all_reviews_delivered(self):
        from django.core import mail
        from django.utils import timezone
        ArticleReview.objects.filter(is_approved__isnull=True).update(
            is_approved=False, comments='Listo', reviewed_at=timezone.now()
        )
        self._login(self.admin)
        response = self.client.post('/api/v1/reviews/send-reminders/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['sent'], 0)
        self.assertEqual(len(mail.outbox), 0)

    def test_only_admin_can_send_reminders(self):
        from django.core import mail

        # Autor bloqueado (403)
        self._login(self.author)
        self.assertEqual(self.client.post('/api/v1/reviews/send-reminders/').status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.client.get('/api/v1/reviews/pending-reminders/').status_code, status.HTTP_403_FORBIDDEN)

        # Miembro Comité Científico bloqueado (403)
        self._login(self.committee)
        self.assertEqual(self.client.post('/api/v1/reviews/send-reminders/').status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.client.get('/api/v1/reviews/pending-reminders/').status_code, status.HTTP_403_FORBIDDEN)

        # Multi-rol (Admin + Comité): bloqueado si su rol activo es COMMITTEE, permitido si es ADMIN
        self.admin.roles.add(self.role_committee)
        self._login(self.admin)
        self.assertEqual(
            self.client.get('/api/v1/reviews/pending-reminders/', HTTP_X_ACTIVE_ROLE='COMMITTEE').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.post('/api/v1/reviews/send-reminders/', HTTP_X_ACTIVE_ROLE='COMMITTEE').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.get('/api/v1/reviews/pending-reminders/', HTTP_X_ACTIVE_ROLE='ADMIN').status_code,
            status.HTTP_200_OK,
        )
        self.assertEqual(len(mail.outbox), 0)


class NotificationSystemTests(APITestCase):
    """Pruebas del sistema de notificaciones internas (In-App) filtrado por rol activo."""

    def setUp(self):
        from datetime import timedelta
        from django.utils import timezone
        from .models import ConferenceDeadline

        self.role_admin, _ = Role.objects.get_or_create(name='Administrador del Sistema')
        self.role_committee, _ = Role.objects.get_or_create(name='Miembro Comité Científico')
        self.role_author, _ = Role.objects.get_or_create(name='Autor')

        self.admin = User.objects.create_user(
            username='notif_admin', email='notif_admin@test.com', password='Password123!'
        )
        self.admin.roles.add(self.role_admin)

        self.author = User.objects.create_user(
            username='notif_author', email='notif_author@test.com', password='Password123!'
        )
        self.author.roles.add(self.role_author)

        self.coauthor_user = User.objects.create_user(
            username='notif_coauthor', email='notif_coauthor@test.com', password='Password123!'
        )
        self.coauthor_user.roles.add(self.role_author)

        # Usuario multi-rol: Comité + Autor
        self.evaluators = []
        for i in range(3):
            ev = User.objects.create_user(
                username=f'notif_eval_{i}',
                email=f'notif_eval_{i}@test.com',
                password='Password123!',
            )
            ev.roles.add(self.role_committee)
            if i == 0:
                ev.roles.add(self.role_author)
            self.evaluators.append(ev)

        now = timezone.now()
        self.deadline = ConferenceDeadline.objects.create(
            submissions_deadline=now + timedelta(days=5),
            reviews_deadline=now + timedelta(days=10),
            corrections_deadline=now + timedelta(days=15),
            final_deadline=now + timedelta(days=20),
        )

    def _auth(self, user):
        token = RefreshToken.for_user(user).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

    def test_full_notification_lifecycle_and_role_filtering(self):
        import json
        from django.core.files.uploadedfile import SimpleUploadedFile
        from .models import Notification

        # 1. Autor postula un artículo -> Admin recibe ARTICLE_SUBMITTED
        self._auth(self.author)
        pdf = SimpleUploadedFile('inicial.pdf', b'%PDF-1.4 init', content_type='application/pdf')
        create_res = self.client.post('/api/v1/articles/', {
            'title': 'Artículo Notificaciones',
            'abstract': 'Resumen de prueba',
            'thematic_line': 'Sistemas Inteligentes',
            'initial_pdf': pdf,
            'coauthors': json.dumps([{
                'first_name': 'Co',
                'last_name': 'Autor',
                'email': self.coauthor_user.email,
                'university': 'Uni Test',
            }]),
        }, format='multipart')
        self.assertEqual(create_res.status_code, status.HTTP_201_CREATED)
        article_id = create_res.data['id']

        self._auth(self.admin)
        admin_notifs = self.client.get('/api/v1/notifications/', HTTP_X_ACTIVE_ROLE='ADMIN')
        self.assertEqual(admin_notifs.status_code, status.HTTP_200_OK)
        self.assertEqual(admin_notifs.data['unread_count'], 1)
        self.assertEqual(admin_notifs.data['results'][0]['type'], 'ARTICLE_SUBMITTED')

        # 2. Admin asigna 3 jurados -> cada jurado recibe REVIEW_ASSIGNED en COMMITTEE
        eval_ids = [ev.id for ev in self.evaluators]
        assign_res = self.client.post(
            f'/api/v1/articles/{article_id}/assign-evaluators/',
            {'evaluator_ids': eval_ids},
            format='json',
            HTTP_X_ACTIVE_ROLE='ADMIN',
        )
        self.assertEqual(assign_res.status_code, status.HTTP_200_OK)

        # Evaluador 0 es multi-rol (COMMITTEE + AUTHOR): debe ver la notificación en COMMITTEE y NO en AUTHOR
        self._auth(self.evaluators[0])
        ev_comm = self.client.get('/api/v1/notifications/', HTTP_X_ACTIVE_ROLE='COMMITTEE')
        self.assertEqual(ev_comm.status_code, status.HTTP_200_OK)
        self.assertEqual(ev_comm.data['unread_count'], 1)
        self.assertEqual(ev_comm.data['results'][0]['type'], 'REVIEW_ASSIGNED')

        ev_auth = self.client.get('/api/v1/notifications/', HTTP_X_ACTIVE_ROLE='AUTHOR')
        self.assertEqual(ev_auth.status_code, status.HTTP_200_OK)
        self.assertEqual(ev_auth.data['unread_count'], 0)
        self.assertEqual(ev_auth.data['results'], [])

        # 3. Admin envía recordatorio al evaluador 1 -> recibe REVIEW_REMINDER
        self._auth(self.admin)
        rem_res = self.client.post(
            '/api/v1/reviews/send-reminders/',
            {'evaluator_ids': [self.evaluators[1].id]},
            format='json',
            HTTP_X_ACTIVE_ROLE='ADMIN',
        )
        self.assertEqual(rem_res.status_code, status.HTTP_200_OK)
        self.assertEqual(
            Notification.objects.filter(
                recipient=self.evaluators[1],
                target_role='COMMITTEE',
                type='REVIEW_REMINDER',
            ).count(),
            1,
        )
        self.assertEqual(
            Notification.objects.filter(
                recipient=self.evaluators[2],
                target_role='COMMITTEE',
                type='REVIEW_REMINDER',
            ).count(),
            0,
        )

        # 4. Jurados califican el artículo
        article = Article.objects.get(id=article_id)
        reviews = {r.evaluator_id: r for r in article.reviews.all()}

        # Primer voto (aprobado) -> autor y coautor reciben ARTICLE_GRADED
        self._auth(self.evaluators[0])
        r0 = self.client.post(f'/api/v1/reviews/{reviews[self.evaluators[0].id].id}/submit-evaluation/', {
            'originality_score': 5,
            'relevance_score': 5,
            'technical_quality_score': 4,
            'comments': 'Buen trabajo.',
            'is_approved': True,
        }, format='json', HTTP_X_ACTIVE_ROLE='COMMITTEE')
        self.assertEqual(r0.status_code, status.HTTP_200_OK)

        # Segundo voto (aprobado) -> artículo pasa a ACEPTADO -> autor y coautor reciben CORRECTIONS_REQUIRED
        self._auth(self.evaluators[1])
        r1 = self.client.post(f'/api/v1/reviews/{reviews[self.evaluators[1].id].id}/submit-evaluation/', {
            'originality_score': 5,
            'relevance_score': 4,
            'technical_quality_score': 5,
            'comments': 'Aceptado con ajustes menores.',
            'is_approved': True,
        }, format='json', HTTP_X_ACTIVE_ROLE='COMMITTEE')
        self.assertEqual(r1.status_code, status.HTTP_200_OK)

        # Tercer voto -> todos los jurados completaron evaluación -> Admin recibe REVIEWS_COMPLETED
        self._auth(self.evaluators[2])
        r2 = self.client.post(f'/api/v1/reviews/{reviews[self.evaluators[2].id].id}/submit-evaluation/', {
            'originality_score': 4,
            'relevance_score': 4,
            'technical_quality_score': 4,
            'comments': 'De acuerdo.',
            'is_approved': True,
        }, format='json', HTTP_X_ACTIVE_ROLE='COMMITTEE')
        self.assertEqual(r2.status_code, status.HTTP_200_OK)

        self._auth(self.admin)
        admin_types = [
            n['type']
            for n in self.client.get('/api/notifications/', HTTP_X_ACTIVE_ROLE='ADMIN').data['results']
        ]
        self.assertIn('REVIEWS_COMPLETED', admin_types)

        self._auth(self.coauthor_user)
        coauthor_types = [
            n['type']
            for n in self.client.get('/api/v1/notifications/', HTTP_X_ACTIVE_ROLE='AUTHOR').data['results']
        ]
        self.assertIn('ARTICLE_GRADED', coauthor_types)
        self.assertIn('CORRECTIONS_REQUIRED', coauthor_types)

        # 5. Autor sube versión corregida -> jurados reciben VERSION_UPDATED
        self._auth(self.author)
        corr_pdf = SimpleUploadedFile('corregido.pdf', b'%PDF-1.4 corr', content_type='application/pdf')
        up_res = self.client.post(f'/api/v1/articles/{article_id}/upload-version/', {
            'version_type': 'CORREGIDA',
            'file': corr_pdf,
        }, format='multipart', HTTP_X_ACTIVE_ROLE='AUTHOR')
        self.assertEqual(up_res.status_code, status.HTTP_201_CREATED)

        for ev in self.evaluators:
            self.assertTrue(
                Notification.objects.filter(
                    recipient=ev, target_role='COMMITTEE', type='VERSION_UPDATED'
                ).exists()
            )

        # 6. Jurado 0 rechaza aval -> CORRECTIONS_REQUIRED; Jurados 1 y 2 aprueban -> ARTICLE_APPROVED
        self._auth(self.evaluators[0])
        self.assertEqual(
            self.client.post(
                f'/api/v1/reviews/{reviews[self.evaluators[0].id].id}/endorse-presentation/',
                {'approved': False},
                format='json',
                HTTP_X_ACTIVE_ROLE='COMMITTEE',
            ).status_code,
            status.HTTP_200_OK,
        )
        self._auth(self.evaluators[1])
        self.client.post(
            f'/api/v1/reviews/{reviews[self.evaluators[1].id].id}/endorse-presentation/',
            {'approved': True},
            format='json',
            HTTP_X_ACTIVE_ROLE='COMMITTEE',
        )
        self._auth(self.evaluators[2])
        self.client.post(
            f'/api/v1/reviews/{reviews[self.evaluators[2].id].id}/endorse-presentation/',
            {'approved': True},
            format='json',
            HTTP_X_ACTIVE_ROLE='COMMITTEE',
        )

        self._auth(self.author)
        author_list = self.client.get('/api/v1/notifications/?active_role=AUTHOR')
        self.assertEqual(author_list.status_code, status.HTTP_200_OK)
        self.assertEqual(author_list.data['results'][0]['type'], 'ARTICLE_APPROVED')

        # 7. Marcar una notificación individual como leída (y no permitir leer la de otro usuario)
        first_id = author_list.data['results'][0]['id']
        read_res = self.client.patch(f'/api/v1/notifications/{first_id}/read/', HTTP_X_ACTIVE_ROLE='AUTHOR')
        self.assertEqual(read_res.status_code, status.HTTP_200_OK)
        self.assertTrue(read_res.data['is_read'])

        self._auth(self.admin)
        forbidden_read = self.client.patch(f'/api/v1/notifications/{first_id}/read/')
        self.assertEqual(forbidden_read.status_code, status.HTTP_404_NOT_FOUND)

        # 8. Marcar todas como leídas solo afecta el rol activo
        Notification.objects.create(
            recipient=self.evaluators[0],
            target_role='AUTHOR',
            type='ARTICLE_GRADED',
            title='Como autor',
            message='Notificación en rol autor',
        )
        self._auth(self.evaluators[0])
        mark_all = self.client.post('/api/v1/notifications/mark-all-read/', HTTP_X_ACTIVE_ROLE='COMMITTEE')
        self.assertEqual(mark_all.status_code, status.HTTP_200_OK)
        self.assertEqual(mark_all.data['unread_count'], 0)

        # Su notificación en AUTHOR sigue sin leer
        ev_auth_after = self.client.get('/api/v1/notifications/', HTTP_X_ACTIVE_ROLE='AUTHOR')
        self.assertEqual(ev_auth_after.data['unread_count'], 1)
        self.assertFalse(ev_auth_after.data['results'][0]['is_read'])

    def test_notifications_limit_20_and_ordering(self):
        from .models import Notification

        for i in range(25):
            Notification.objects.create(
                recipient=self.author,
                target_role='AUTHOR',
                type='ARTICLE_GRADED',
                title=f'Notif {i}',
                message=f'Mensaje {i}',
            )

        self._auth(self.author)
        res = self.client.get('/api/v1/notifications/', HTTP_X_ACTIVE_ROLE='AUTHOR')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res.data['results']), 20)
        self.assertEqual(res.data['unread_count'], 25)
        self.assertEqual(res.data['results'][0]['title'], 'Notif 24')

    def test_delete_single_and_clear_notifications_by_role(self):
        from .models import Notification

        n1 = Notification.objects.create(
            recipient=self.evaluators[0],
            target_role='COMMITTEE',
            type='REVIEW_ASSIGNED',
            title='Comité 1',
            message='Mensaje comité 1',
        )
        n2 = Notification.objects.create(
            recipient=self.evaluators[0],
            target_role='COMMITTEE',
            type='REVIEW_REMINDER',
            title='Comité 2',
            message='Mensaje comité 2',
        )
        n_author = Notification.objects.create(
            recipient=self.evaluators[0],
            target_role='AUTHOR',
            type='ARTICLE_GRADED',
            title='Autor 1',
            message='Mensaje autor 1',
        )

        # Otro usuario no puede eliminar la notificación
        self._auth(self.author)
        self.assertEqual(
            self.client.delete(f'/api/v1/notifications/{n1.id}/').status_code,
            status.HTTP_404_NOT_FOUND,
        )

        # Propietario elimina una notificación individual
        self._auth(self.evaluators[0])
        del_res = self.client.delete(
            f'/api/v1/notifications/{n1.id}/',
            HTTP_X_ACTIVE_ROLE='COMMITTEE',
        )
        self.assertEqual(del_res.status_code, status.HTTP_200_OK)
        self.assertEqual(del_res.data['unread_count'], 1)
        self.assertFalse(Notification.objects.filter(id=n1.id).exists())
        self.assertTrue(Notification.objects.filter(id=n2.id).exists())

        # Limpiar todas las de COMMITTEE no borra las de AUTHOR
        clear_res = self.client.delete(
            '/api/v1/notifications/clear/',
            HTTP_X_ACTIVE_ROLE='COMMITTEE',
        )
        self.assertEqual(clear_res.status_code, status.HTTP_200_OK)
        self.assertEqual(clear_res.data['unread_count'], 0)
        self.assertFalse(Notification.objects.filter(id=n2.id).exists())
        self.assertTrue(Notification.objects.filter(id=n_author.id).exists())


class MultiEditionAndDecisionEmailTests(APITestCase):
    def setUp(self):
        self.role_admin, _ = Role.objects.get_or_create(name='Administrador del Sistema')
        self.role_committee, _ = Role.objects.get_or_create(name='Miembro Comité Científico')
        self.role_author, _ = Role.objects.get_or_create(name='Autor')

        self.admin = User.objects.create_user(
            username='admin_mc', email='admin_mc@test.com', password='Password123!'
        )
        self.admin.roles.add(self.role_admin)

        self.author = User.objects.create_user(
            username='autor_mc', email='autor_mc@test.com', password='Password123!',
            first_name='Ana', last_name='Gomez',
        )
        self.author.roles.add(self.role_author)

        self.evaluators = []
        for i in range(3):
            u = User.objects.create_user(
                username=f'eval_mc_{i}', email=f'eval_mc_{i}@test.com', password='Password123!'
            )
            u.roles.add(self.role_committee)
            self.evaluators.append(u)

    def test_multi_edition_isolation_and_conference_management(self):
        from .models import Conference

        self.client.force_authenticate(user=self.admin)
        list_res = self.client.get('/api/v1/conferences/')
        self.assertEqual(list_res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(list_res.data), 1)
        conf_2026_id = list_res.data[0]['id']

        # Crear segunda edición 2027 (sin activar aún)
        create_res = self.client.post('/api/v1/conferences/', {
            'name': 'SciConf 2027',
            'year': 2027,
            'description': 'Segunda edición',
            'is_active': False,
        }, format='json')
        self.assertEqual(create_res.status_code, status.HTTP_201_CREATED)
        conf_2027_id = create_res.data['id']

        # Crear artículo en 2026 y otro en 2027 usando X-Conference-Id
        self.client.force_authenticate(user=self.author)
        res_a26 = self.client.post('/api/v1/articles/', {
            'title': 'Paper 2026',
            'abstract': 'Resumen 2026',
            'thematic_line': 'Sistemas Inteligentes',
        }, format='json', HTTP_X_CONFERENCE_ID=str(conf_2026_id))
        self.assertEqual(res_a26.status_code, status.HTTP_201_CREATED)

        res_a27 = self.client.post('/api/v1/articles/', {
            'title': 'Paper 2027',
            'abstract': 'Resumen 2027',
            'thematic_line': 'Sistemas de software',
        }, format='json', HTTP_X_CONFERENCE_ID=str(conf_2027_id))
        self.assertEqual(res_a27.status_code, status.HTTP_201_CREATED)

        # Cada edición solo ve sus propios artículos
        list_26 = self.client.get('/api/v1/articles/', HTTP_X_CONFERENCE_ID=str(conf_2026_id)).data
        list_27 = self.client.get('/api/v1/articles/', HTTP_X_CONFERENCE_ID=str(conf_2027_id)).data
        self.assertEqual([a['title'] for a in list_26], ['Paper 2026'])
        self.assertEqual([a['title'] for a in list_27], ['Paper 2027'])

        # Dashboard aislado por edición
        self.client.force_authenticate(user=self.admin)
        dash_27 = self.client.get('/api/v1/dashboard/summary/', HTTP_X_CONFERENCE_ID=str(conf_2027_id))
        self.assertEqual(dash_27.status_code, status.HTTP_200_OK)
        self.assertEqual(dash_27.data['conference']['id'], conf_2027_id)
        self.assertEqual(dash_27.data['kpis']['total_articles'], 1)

        # No se puede eliminar una edición con artículos
        del_res = self.client.delete(f'/api/v1/conferences/{conf_2027_id}/')
        self.assertEqual(del_res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertTrue(Conference.objects.filter(id=conf_2027_id).exists())

    def test_article_decision_emails_and_agenda_in_app_notifications(self):
        from django.core import mail
        from .models import Article, ArticleReview, ArticleStatus, Notification

        article = Article.objects.create(
            title='Artículo Decisiones Email',
            abstract='Resumen de prueba',
            thematic_line='Sistemas Inteligentes',
            author=self.author,
            status=ArticleStatus.EN_REVISION,
        )
        reviews = [
            ArticleReview.objects.create(article=article, evaluator=ev)
            for ev in self.evaluators
        ]

        mail.outbox.clear()
        # Con solo 2 de 3 evaluaciones aún no debe cambiar a ACEPTADO (se requieren las 3 evaluaciones)
        for idx in (0, 1):
            self.client.force_authenticate(user=self.evaluators[idx])
            res = self.client.post(f'/api/v1/reviews/{reviews[idx].id}/submit-evaluation/', {
                'originality_score': 5,
                'relevance_score': 5,
                'technical_quality_score': 5,
                'comments': 'Excelente trabajo.',
                'is_approved': True,
            }, format='json', HTTP_X_ACTIVE_ROLE='COMMITTEE')
            self.assertEqual(res.status_code, status.HTTP_200_OK)

        article.refresh_from_db()
        self.assertEqual(article.status, ArticleStatus.EN_REVISION)

        # Al llegar la 3ra evaluación (incluso negativa), 2 >= 2 aprueban -> pasa a ACEPTADO y envía correo
        self.client.force_authenticate(user=self.evaluators[2])
        res3 = self.client.post(f'/api/v1/reviews/{reviews[2].id}/submit-evaluation/', {
            'originality_score': 3,
            'relevance_score': 3,
            'technical_quality_score': 3,
            'comments': 'Tiene aspectos por mejorar.',
            'is_approved': False,
        }, format='json', HTTP_X_ACTIVE_ROLE='COMMITTEE')
        self.assertEqual(res3.status_code, status.HTTP_200_OK)

        article.refresh_from_db()
        self.assertEqual(article.status, ArticleStatus.ACEPTADO)

        decision_emails = [m for m in mail.outbox if 'ACEPTADO' in m.subject]
        self.assertEqual(len(decision_emails), 1)
        self.assertIn(self.author.email, decision_emails[0].to)

        # Agenda publicada registra notificación In-App AGENDA_PUBLISHED y expone article_abstract
        article.status = ArticleStatus.CON_AVAL_PRESENTACION
        article.save(update_fields=['status'])
        self.client.force_authenticate(user=self.admin)
        self.assertEqual(
            self.client.post('/api/v1/agenda/auto-generate/').status_code,
            status.HTTP_200_OK,
        )
        mail.outbox.clear()
        pub_res = self.client.post('/api/v1/agenda/publish/')
        self.assertEqual(pub_res.status_code, status.HTTP_200_OK)
        self.assertTrue(
            Notification.objects.filter(
                recipient=self.author,
                target_role='AUTHOR',
                type='AGENDA_PUBLISHED',
                article=article,
            ).exists()
        )
        self.assertGreaterEqual(len(mail.outbox), 1)

        overview = self.client.get('/api/v1/agenda/overview/').data
        slot_data = overview['sessions'][0]['slots'][0]
        self.assertEqual(slot_data['article_abstract'], 'Resumen de prueba')

    def test_block_b_expertise_deadlines_history_and_weekday_rules(self):
        from datetime import timedelta
        from django.utils import timezone
        from django.core.files.uploadedfile import SimpleUploadedFile
        from .models import Article, ArticleReview, ArticleStatus, ConferenceDeadline

        # 1. Experticia temática declarada prioriza al jurado en sugerencias
        self.evaluators[2].expertise_lines = ['Sistemas Inteligentes']
        self.evaluators[2].save(update_fields=['expertise_lines'])

        art = Article.objects.create(
            title='IA con Historial',
            abstract='Abstract',
            thematic_line='Sistemas Inteligentes',
            author=self.author,
        )
        self.client.force_authenticate(user=self.admin)
        sugg = self.client.get(f'/api/v1/articles/{art.id}/suggest-evaluators/').data
        self.assertTrue(sugg['candidates'][0]['has_thematic_expertise'])
        self.assertEqual(sugg['candidates'][0]['id'], self.evaluators[2].id)

        # 2. Historial de versiones INICIAL se conserva al subir múltiples PDFs
        self.client.force_authenticate(user=self.author)
        pdf1 = SimpleUploadedFile('v1.pdf', b'%PDF-1.4 one', content_type='application/pdf')
        pdf2 = SimpleUploadedFile('v2.pdf', b'%PDF-1.4 two', content_type='application/pdf')
        self.assertEqual(
            self.client.post(f'/api/v1/articles/{art.id}/upload-version/', {
                'version_type': 'INICIAL', 'file': pdf1,
            }, format='multipart').status_code,
            status.HTTP_201_CREATED,
        )
        self.assertEqual(
            self.client.post(f'/api/v1/articles/{art.id}/upload-version/', {
                'version_type': 'INICIAL', 'file': pdf2,
            }, format='multipart').status_code,
            status.HTTP_201_CREATED,
        )
        self.assertEqual(art.versions.count(), 2)

        # 3. Borrado duro de artículo bloqueado (405) y deshabilitar rechaza reactivación
        self.assertEqual(
            self.client.delete(f'/api/v1/articles/{art.id}/').status_code,
            status.HTTP_405_METHOD_NOT_ALLOWED,
        )
        self.client.force_authenticate(user=self.evaluators[0])
        self.assertEqual(
            self.client.post(f'/api/v1/articles/{art.id}/disable/', {'is_active': True}, format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # 4. Orden cronológico de fechas límite y bloqueo de evaluación tras reviews_deadline
        now = timezone.now()
        self.client.force_authenticate(user=self.admin)
        bad_deadlines = self.client.post('/api/v1/deadlines/', {
            'submissions_deadline': (now + timedelta(days=5)).isoformat(),
            'reviews_deadline': (now + timedelta(days=2)).isoformat(),
            'corrections_deadline': (now + timedelta(days=8)).isoformat(),
            'final_deadline': (now + timedelta(days=10)).isoformat(),
        }, format='json')
        self.assertEqual(bad_deadlines.status_code, status.HTTP_400_BAD_REQUEST)

        ConferenceDeadline.objects.create(
            conference=art.conference,
            submissions_deadline=now - timedelta(days=5),
            reviews_deadline=now - timedelta(hours=1),
            corrections_deadline=now + timedelta(days=5),
            final_deadline=now + timedelta(days=10),
        )
        rev = ArticleReview.objects.create(article=art, evaluator=self.evaluators[0])
        self.client.force_authenticate(user=self.evaluators[0])
        late_eval = self.client.post(f'/api/v1/reviews/{rev.id}/submit-evaluation/', {
            'originality_score': 4,
            'relevance_score': 4,
            'technical_quality_score': 4,
            'comments': 'Tarde',
            'is_approved': True,
        }, format='json', HTTP_X_ACTIVE_ROLE='COMMITTEE')
        self.assertEqual(late_eval.status_code, status.HTTP_400_BAD_REQUEST)

        # 5. Agenda rechaza fechas en fin de semana (sábado 2026-12-12)
        self.client.force_authenticate(user=self.admin)
        weekend_cfg = self.client.post('/api/v1/agenda/config/', {
            'start_date': '2026-12-12',
            'end_date': '2026-12-13',
            'daily_start_time': '08:00',
            'daily_end_time': '18:00',
            'lunch_start_time': '12:00',
            'lunch_end_time': '14:00',
            'presentation_duration_minutes': 45,
        }, format='json')
        self.assertEqual(weekend_cfg.status_code, status.HTTP_400_BAD_REQUEST)


