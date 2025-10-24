# backend/scripts/setup_test_data.py
import asyncio
import sys
from datetime import datetime, timedelta
sys.path.append('.')  # Add the current directory to path

from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker
from sqlalchemy import select
from decimal import Decimal

# Import models directly from the models module
# Import models directly from the models module
from app.db.models.user import User, UserRole, SuperAdmin
from app.db.models.school_term import SchoolTerm
from app.db.models.university import University
from app.db.models.school_term import SchoolTerm
from app.db.models.university import University
from app.db.models.academic import Subject
from app.db.models.enrollment import SubjectOffering, StudentEnrollment
from app.db.models.department import MajorDepartment
from app.db.models.department_assignment import UserDepartmentAssignment
from app.db.models.evaluation_form import (
    EvaluationFormTemplate, 
    EvaluationCriterion, 
    EvaluationQuestion, 
    EvaluationOpenEndedQuestion
)
from app.db.models.evaluation_submission import (
    EvaluationFormAssignment, 
    EvaluationSubmission, 
    EvaluationAnswer, 
    EvaluationOpenEndedAnswer
)
from app.core.security import get_password_hash

# Database URL - update this to match your configuration
DATABASE_URL = "mysql+aiomysql://root@localhost:3307/proficiency_db"

# Password to use for all test accounts
PASSWORD = "password123"

async def setup_test_data():
    # Create async engine and session
    engine = create_async_engine(DATABASE_URL)
    async_session = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    
    async with async_session() as db:
        try:
            # Hash the password once for all users
            hashed_password = get_password_hash(PASSWORD)
            print(f"Using hashed password: {hashed_password}")
            
            # 1. Create university
            university = University(
                name='Test University',
                barangay='Test Barangay',
                city='Test City',
                contact_email='test@university.com',
                status='active',
                is_active=True
            )
            db.add(university)
            await db.flush()
            print(f"Created university: {university.name}")

            # Create superadmin
            superadmin = SuperAdmin(
                username='superadmin',
                email='superadmin@system.com',
                password_hash=hashed_password,
                super_admin_pin_code='123456',  # 6-digit PIN code required for superadmins
                last_name='Super',
                first_name='Admin',
                status='active',
                is_active=True
            )
            db.add(superadmin)
            await db.flush()
            print(f"Created superadmin: {superadmin.username}")
                        
            # 2. Create school term
            school_term = SchoolTerm(
                university_id=university.university_id,
                school_year='2023-2024',
                semester='1st semester',
                teaching_modality='face-to-face',
                start_date=datetime(2023, 8, 1).date(),
                end_date=datetime(2023, 12, 31).date(),
                is_active=True
            )
            db.add(school_term)
            await db.flush()
            print(f"Created school term: {school_term.school_year} {school_term.semester}")
            
            # 3. Create subjects
            subjects = [
                Subject(
                    university_id=university.university_id,
                    subject_code='MATH101',
                    name='Basic Mathematics',
                    is_active=True
                ),
                Subject(
                    university_id=university.university_id,
                    subject_code='ENG101',
                    name='English Composition',
                    is_active=True
                ),
                Subject(
                    university_id=university.university_id,
                    subject_code='SCI101',
                    name='Introduction to Science',
                    is_active=True
                ),
                Subject(
                    university_id=university.university_id,
                    subject_code='CS101',
                    name='Introduction to Computer Science',
                    is_active=True
                ),
                Subject(
                    university_id=university.university_id,
                    subject_code='PHYS101',
                    name='Physics Fundamentals',
                    is_active=True
                ),
                Subject(
                    university_id=university.university_id,
                    subject_code='HIST101',
                    name='World History',
                    is_active=True
                )
            ]
            for subject in subjects:
                db.add(subject)
            await db.flush()
            print(f"Created {len(subjects)} subjects")
            
            # 4. Create users (admin, students, and faculty)
            users = [
                # Admin
                User(
                    university_id=university.university_id, 
                    school_id='ADM001', 
                    username='admin', 
                    email='admin@test.com', 
                    password_hash=hashed_password, 
                    last_name='Admin', 
                    first_name='System', 
                    status='active', 
                    email_verified=True, 
                    is_active=True
                ),
                # Students
                User(
                    university_id=university.university_id, 
                    school_id='STU001', 
                    username='student1', 
                    email='student1@test.com', 
                    password_hash=hashed_password, 
                    last_name='Student1', 
                    first_name='Test', 
                    status='active', 
                    email_verified=True, 
                    is_active=True
                ),
                User(
                    university_id=university.university_id, 
                    school_id='STU002', 
                    username='student2', 
                    email='student2@test.com', 
                    password_hash=hashed_password, 
                    last_name='Student2', 
                    first_name='Test', 
                    status='active', 
                    email_verified=True, 
                    is_active=True
                ),
                # Faculty
                User(
                    university_id=university.university_id, 
                    school_id='FAC001', 
                    username='faculty1', 
                    email='faculty1@test.com', 
                    password_hash=hashed_password, 
                    last_name='Faculty1', 
                    first_name='Test', 
                    status='active', 
                    email_verified=True, 
                    is_active=True
                ),
                User(
                    university_id=university.university_id, 
                    school_id='FAC002', 
                    username='faculty2', 
                    email='faculty2@test.com', 
                    password_hash=hashed_password, 
                    last_name='Faculty2', 
                    first_name='Test', 
                    status='active', 
                    email_verified=True, 
                    is_active=True
                ),
                User(
                    university_id=university.university_id, 
                    school_id='FAC003', 
                    username='faculty3', 
                    email='faculty3@test.com', 
                    password_hash=hashed_password, 
                    last_name='Faculty3', 
                    first_name='Test', 
                    status='active', 
                    email_verified=True, 
                    is_active=True
                ),
                # Department Head
                User(
                    university_id=university.university_id, 
                    school_id='DEPT001', 
                    username='depthead1', 
                    email='depthead1@test.com', 
                    password_hash=hashed_password, 
                    last_name='DepartmentHead', 
                    first_name='Test', 
                    status='active', 
                    email_verified=True, 
                    is_active=True
                )
            ]
            for user in users:
                db.add(user)
            await db.flush()
            print(f"Created {len(users)} users")
            
            # 5. Assign roles
            roles = [
                UserRole(user_id=users[0].user_id, role='admin', is_active=True),    # Admin
                UserRole(user_id=users[1].user_id, role='student', is_active=True),  # Student1
                UserRole(user_id=users[2].user_id, role='student', is_active=True),  # Student2
                UserRole(user_id=users[3].user_id, role='faculty', is_active=True),  # Faculty1
                UserRole(user_id=users[4].user_id, role='faculty', is_active=True),  # Faculty2
                UserRole(user_id=users[5].user_id, role='faculty', is_active=True),  # Faculty3
                UserRole(user_id=users[6].user_id, role='department_head', is_active=True)  # DepartmentHead
            ]
            for role in roles:
                db.add(role)
            await db.flush()
            print(f"Assigned roles to users")
            
            # 5.5. Create department and assign department head
            department = MajorDepartment(
                university_id=university.university_id,
                department_head_id=users[6].user_id,  # DepartmentHead
                name='Computer Science Department',
                acronym='CS',
                description='Department of Computer Science',
                is_active=True
            )
            db.add(department)
            await db.flush()
            print(f"Created department: {department.name} with department head: {users[6].username}")
            
            # 5.6. Create user department assignments for faculty
            department_assignments = [
                UserDepartmentAssignment(
                    user_id=users[3].user_id,  # Faculty1
                    major_department_id=department.major_department_id,
                    is_active=True
                ),
                UserDepartmentAssignment(
                    user_id=users[4].user_id,  # Faculty2
                    major_department_id=department.major_department_id,
                    is_active=True
                ),
                UserDepartmentAssignment(
                    user_id=users[5].user_id,  # Faculty3
                    major_department_id=department.major_department_id,
                    is_active=True
                )
            ]
            for assignment in department_assignments:
                db.add(assignment)
            await db.flush()
            print(f"Created {len(department_assignments)} user department assignments")
            
            # 6. Create subject offerings
            subject_offerings = [
                SubjectOffering(
                    subject_offering_code='MATH101-A',
                    university_id=university.university_id,
                    subject_id=subjects[0].subject_id,
                    school_term_id=school_term.school_term_id,
                    faculty_user_id=users[3].user_id,  # Faculty1
                    major_department_id=department.major_department_id,  # Assign to department
                    start_time=datetime.strptime('08:00:00', '%H:%M:%S').time(),
                    end_time=datetime.strptime('09:30:00', '%H:%M:%S').time(),
                    days='MWF',
                    room="Room 101",
                    is_active=True
                ),
                SubjectOffering(
                    subject_offering_code='ENG101-A',
                    university_id=university.university_id,
                    subject_id=subjects[1].subject_id,
                    school_term_id=school_term.school_term_id,
                    faculty_user_id=users[4].user_id,  # Faculty2
                    major_department_id=department.major_department_id,  # Assign to department
                    start_time=datetime.strptime('10:00:00', '%H:%M:%S').time(),
                    end_time=datetime.strptime('11:30:00', '%H:%M:%S').time(),
                    days='TTH',
                    room="Room 102",
                    is_active=True
                ),
                SubjectOffering(
                    subject_offering_code='SCI101-A',
                    university_id=university.university_id,
                    subject_id=subjects[2].subject_id,
                    school_term_id=school_term.school_term_id,
                    faculty_user_id=users[5].user_id,  # Faculty3
                    major_department_id=department.major_department_id,  # Assign to department
                    start_time=datetime.strptime('13:00:00', '%H:%M:%S').time(),
                    end_time=datetime.strptime('14:30:00', '%H:%M:%S').time(),
                    days='MWF',
                    room="Room 103",
                    is_active=True
                ),
                # New subjects for demonstration (no evaluations yet)
                SubjectOffering(
                    subject_offering_code='CS101-A',
                    university_id=university.university_id,
                    subject_id=subjects[3].subject_id,
                    school_term_id=school_term.school_term_id,
                    faculty_user_id=users[3].user_id,  # Faculty1
                    major_department_id=department.major_department_id,
                    start_time=datetime.strptime('14:00:00', '%H:%M:%S').time(),
                    end_time=datetime.strptime('15:30:00', '%H:%M:%S').time(),
                    days='TTH',
                    room="Room 104",
                    is_active=True
                ),
                SubjectOffering(
                    subject_offering_code='PHYS101-A',
                    university_id=university.university_id,
                    subject_id=subjects[4].subject_id,
                    school_term_id=school_term.school_term_id,
                    faculty_user_id=users[4].user_id,  # Faculty2
                    major_department_id=department.major_department_id,
                    start_time=datetime.strptime('16:00:00', '%H:%M:%S').time(),
                    end_time=datetime.strptime('17:30:00', '%H:%M:%S').time(),
                    days='MWF',
                    room="Room 105",
                    is_active=True
                ),
                SubjectOffering(
                    subject_offering_code='HIST101-A',
                    university_id=university.university_id,
                    subject_id=subjects[5].subject_id,
                    school_term_id=school_term.school_term_id,
                    faculty_user_id=users[5].user_id,  # Faculty3
                    major_department_id=department.major_department_id,
                    start_time=datetime.strptime('18:00:00', '%H:%M:%S').time(),
                    end_time=datetime.strptime('19:30:00', '%H:%M:%S').time(),
                    days='TTH',
                    room="Room 106",
                    is_active=True
                )
            ]
            for offering in subject_offerings:
                db.add(offering)
            await db.flush()
            print(f"Created {len(subject_offerings)} subject offerings")
            
            # 7. Enroll students in subjects
            enrollments = [
                # Original subjects (with evaluations)
                StudentEnrollment(
                    student_user_id=users[1].user_id,  # Student1
                    subject_offering_id=subject_offerings[0].subject_offering_id,  # MATH101
                    is_active=True
                ),
                StudentEnrollment(
                    student_user_id=users[1].user_id,  # Student1
                    subject_offering_id=subject_offerings[1].subject_offering_id,  # ENG101
                    is_active=True
                ),
                StudentEnrollment(
                    student_user_id=users[1].user_id,  # Student1
                    subject_offering_id=subject_offerings[2].subject_offering_id,  # SCI101
                    is_active=True
                ),
                StudentEnrollment(
                    student_user_id=users[2].user_id,  # Student2
                    subject_offering_id=subject_offerings[0].subject_offering_id,  # MATH101
                    is_active=True
                ),
                StudentEnrollment(
                    student_user_id=users[2].user_id,  # Student2
                    subject_offering_id=subject_offerings[1].subject_offering_id,  # ENG101
                    is_active=True
                ),
                StudentEnrollment(
                    student_user_id=users[2].user_id,  # Student2
                    subject_offering_id=subject_offerings[2].subject_offering_id,  # SCI101
                    is_active=True
                ),
                # New subjects for demonstration (NO evaluations yet)
                StudentEnrollment(
                    student_user_id=users[1].user_id,  # Student1
                    subject_offering_id=subject_offerings[3].subject_offering_id,  # CS101
                    is_active=True
                ),
                StudentEnrollment(
                    student_user_id=users[1].user_id,  # Student1
                    subject_offering_id=subject_offerings[4].subject_offering_id,  # PHYS101
                    is_active=True
                ),
                StudentEnrollment(
                    student_user_id=users[1].user_id,  # Student1
                    subject_offering_id=subject_offerings[5].subject_offering_id,  # HIST101
                    is_active=True
                ),
                StudentEnrollment(
                    student_user_id=users[2].user_id,  # Student2
                    subject_offering_id=subject_offerings[3].subject_offering_id,  # CS101
                    is_active=True
                ),
                StudentEnrollment(
                    student_user_id=users[2].user_id,  # Student2
                    subject_offering_id=subject_offerings[4].subject_offering_id,  # PHYS101
                    is_active=True
                ),
                StudentEnrollment(
                    student_user_id=users[2].user_id,  # Student2
                    subject_offering_id=subject_offerings[5].subject_offering_id,  # HIST101
                    is_active=True
                )
            ]
            for enrollment in enrollments:
                db.add(enrollment)
            await db.flush()
            print(f"Created {len(enrollments)} student enrollments")
            
            # 8. Create evaluation form template
            form_template = EvaluationFormTemplate(
                name='Standard Faculty Evaluation Form',
                description='Default evaluation form for faculty members',
                instructions='Please rate your instructor on each criterion',
                likert_scale_min=1,
                likert_scale_max=5,
                university_id=university.university_id,
                status='active',
                created_by_user_id=users[0].user_id  # Admin created this
            )
            db.add(form_template)
            await db.flush()
            print(f"Created evaluation form template: {form_template.name}")
            
            # 9. Create evaluation criteria
            criteria = [
                EvaluationCriterion(
                    name='Knowledge of Subject Matter', 
                    description='Demonstrates mastery and up-to-date knowledge of the subject', 
                    weight=Decimal('20.00'), 
                    order=1, 
                    form_template_id=form_template.form_template_id
                ),
                EvaluationCriterion(
                    name='Teaching Methods', 
                    description='Uses effective teaching strategies and explains concepts clearly', 
                    weight=Decimal('20.00'), 
                    order=2, 
                    form_template_id=form_template.form_template_id
                ),
                EvaluationCriterion(
                    name='Class Management', 
                    description='Maintains discipline and creates a conducive learning environment', 
                    weight=Decimal('20.00'), 
                    order=3, 
                    form_template_id=form_template.form_template_id
                ),
                EvaluationCriterion(
                    name='Student Interaction', 
                    description='Encourages participation and responds well to questions', 
                    weight=Decimal('20.00'), 
                    order=4, 
                    form_template_id=form_template.form_template_id
                ),
                EvaluationCriterion(
                    name='Assessment Methods', 
                    description='Uses fair and appropriate evaluation methods', 
                    weight=Decimal('20.00'), 
                    order=5, 
                    form_template_id=form_template.form_template_id
                )
            ]
            for criterion in criteria:
                db.add(criterion)
            await db.flush()
            print(f"Created {len(criteria)} evaluation criteria")
            
            # 10. Create evaluation questions
            questions = [
                # Knowledge of Subject Matter
                EvaluationQuestion(
                    question_text='Shows mastery of the subject matter', 
                    criterion_id=criteria[0].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=1, 
                    is_required=True, 
                    is_active=True
                ),
                EvaluationQuestion(
                    question_text='Explains the subject matter clearly and accurately', 
                    criterion_id=criteria[0].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=2, 
                    is_required=True, 
                    is_active=True
                ),
                EvaluationQuestion(
                    question_text='Relates the subject to real-life situations when applicable', 
                    criterion_id=criteria[0].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=3, 
                    is_required=True, 
                    is_active=True
                ),
                
                # Teaching Methods
                EvaluationQuestion(
                    question_text='Uses teaching methods that help students learn', 
                    criterion_id=criteria[1].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=1, 
                    is_required=True, 
                    is_active=True
                ),
                EvaluationQuestion(
                    question_text='Presents lessons in an organized manner', 
                    criterion_id=criteria[1].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=2, 
                    is_required=True, 
                    is_active=True
                ),
                EvaluationQuestion(
                    question_text='Uses appropriate teaching aids and technology', 
                    criterion_id=criteria[1].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=3, 
                    is_required=True, 
                    is_active=True
                ),
                
                # Class Management
                EvaluationQuestion(
                    question_text='Maintains order and discipline in class', 
                    criterion_id=criteria[2].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=1, 
                    is_required=True, 
                    is_active=True
                ),
                EvaluationQuestion(
                    question_text='Makes good use of class time', 
                    criterion_id=criteria[2].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=2, 
                    is_required=True, 
                    is_active=True
                ),
                EvaluationQuestion(
                    question_text='Creates a conducive learning environment', 
                    criterion_id=criteria[2].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=3, 
                    is_required=True, 
                    is_active=True
                ),
                
                # Student Interaction
                EvaluationQuestion(
                    question_text='Encourages student participation', 
                    criterion_id=criteria[3].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=1, 
                    is_required=True, 
                    is_active=True
                ),
                EvaluationQuestion(
                    question_text='Responds well to student questions', 
                    criterion_id=criteria[3].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=2, 
                    is_required=True, 
                    is_active=True
                ),
                EvaluationQuestion(
                    question_text='Shows concern for student learning', 
                    criterion_id=criteria[3].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=3, 
                    is_required=True, 
                    is_active=True
                ),
                
                # Assessment Methods
                EvaluationQuestion(
                    question_text='Uses fair methods of evaluating student performance', 
                    criterion_id=criteria[4].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=1, 
                    is_required=True, 
                    is_active=True
                ),
                EvaluationQuestion(
                    question_text='Provides timely feedback on student work', 
                    criterion_id=criteria[4].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=2, 
                    is_required=True, 
                    is_active=True
                ),
                EvaluationQuestion(
                    question_text='Gives clear instructions for assignments and tests', 
                    criterion_id=criteria[4].criterion_id, 
                    form_template_id=form_template.form_template_id, 
                    order=3, 
                    is_required=True, 
                    is_active=True
                )
            ]
            for question in questions:
                db.add(question)
            await db.flush()
            print(f"Created {len(questions)} evaluation questions")
            
            # 11. Create open-ended questions
            open_ended_questions = [
                EvaluationOpenEndedQuestion(
                    question_text='What are the strengths of this faculty member?',
                    form_template_id=form_template.form_template_id,
                    order=1,
                    is_required=False,
                    is_active=True
                ),
                EvaluationOpenEndedQuestion(
                    question_text='What areas could this faculty member improve on?',
                    form_template_id=form_template.form_template_id,
                    order=2,
                    is_required=False,
                    is_active=True
                ),
                EvaluationOpenEndedQuestion(
                    question_text='Additional comments or suggestions:',
                    form_template_id=form_template.form_template_id,
                    order=3,
                    is_required=False,
                    is_active=True
                )
            ]
            for question in open_ended_questions:
                db.add(question)
            await db.flush()
            print(f"Created {len(open_ended_questions)} open-ended questions")
            
            # 12. Create form assignment
            now = datetime.now()
            form_assignment = EvaluationFormAssignment(
                university_id=university.university_id,
                school_term_id=school_term.school_term_id,
                form_template_id=form_template.form_template_id,
                assessment_period='midterm',
                start_date_time=now,
                end_date_time=now + timedelta(days=7),
                status='active'
            )
            db.add(form_assignment)
            await db.flush()
            
            # 13. Create evaluation submissions with answers
            print("Creating evaluation submissions...")
            
            # Get students and faculty for submissions
            students_query = select(User).join(UserRole).where(
                UserRole.role == 'student',
                UserRole.is_active == True
            ).limit(10)
            students = await db.execute(students_query)
            students = students.scalars().all()
            
            faculty_query = select(User).join(UserRole).where(
                UserRole.role == 'faculty',
                UserRole.is_active == True
            ).limit(3)
            faculty = await db.execute(faculty_query)
            faculty = faculty.scalars().all()
            
            # Get only the first 3 subject offerings (MATH101, ENG101, SCI101) for evaluations
            # The new subjects (CS101, PHYS101, HIST101) will have NO evaluations for demonstration
            subject_offerings = await db.execute(select(SubjectOffering).limit(3))
            subject_offerings = subject_offerings.scalars().all()
            
            submission_count = 0
            for student in students:
                for faculty_member in faculty:
                    for subject_offering in subject_offerings:
                        # Create evaluation submission
                        submission = EvaluationSubmission(
                            student_user_id=student.user_id,
                            subject_offering_id=subject_offering.subject_offering_id,
                            form_assignment_id=form_assignment.form_assignment_id,
                            university_id=university.university_id,
                            evaluation_start_time=now,
                            evaluation_end_time=now + timedelta(minutes=30),
                            status='submitted'
                        )
                        db.add(submission)
                        await db.flush()
                        
                        # Create numerical answers
                        for question in questions:
                            # Random rating between 3-5 (mostly positive for testing)
                            import random
                            rating = random.choice([3, 4, 4, 4, 5, 5])
                            
                            answer = EvaluationAnswer(
                                submission_id=submission.submission_id,
                                question_id=question.question_id,
                                answer_value=rating
                            )
                            db.add(answer)
                        
                        # Create open-ended answers with mixed sentiment distribution
                        import random
                        
                        # Categorize responses by sentiment
                        positive_responses = [
                            "The professor is excellent and explains concepts very clearly!",
                            "Amazing teacher! Very helpful and knowledgeable.",
                            "Outstanding instructor with great teaching methods.",
                            "The professor is very engaging and makes learning fun.",
                            "Excellent course! The professor is very supportive.",
                            "Great teacher! Very clear explanations and helpful feedback.",
                            "The professor is fantastic and really cares about students.",
                            "Outstanding knowledge and teaching skills!",
                            "The professor is wonderful and very approachable.",
                            "Excellent instructor! Makes complex topics easy to understand."
                        ]
                        
                        neutral_responses = [
                            "The professor is average. Nothing particularly good or bad about the course.",
                            "The course is neither excellent nor terrible. It's just okay.",
                            "The instructor is neither great nor awful. The course is mediocre.",
                            "The professor is neither helpful nor unhelpful. The course is standard.",
                            "The teaching is neither good nor bad. It's just average.",
                            "The course is neither interesting nor boring. It's just there.",
                            "The professor is neither engaging nor dull. The course is fine.",
                            "The instructor is neither clear nor confusing. The course is normal.",
                            "The teaching is neither effective nor ineffective. It's just okay.",
                            "The course is neither well-organized nor poorly organized. It's average."
                        ]
                        
                        negative_responses = [
                            "The professor is confusing and doesn't explain things clearly.",
                            "Poor instructor! The lectures are boring and unorganized.",
                            "The professor seems unprepared and often goes off-topic.",
                            "Very disappointing. The professor lacks enthusiasm and clarity.",
                            "The course is poorly organized and the professor is unhelpful.",
                            "Terrible instructor! No clear explanations or support.",
                            "The professor is unprofessional and creates a negative environment.",
                            "Worst course ever! The professor is completely ineffective.",
                            "The professor is disinterested and provides no useful guidance.",
                            "Very poor teaching quality. The professor needs improvement."
                        ]
                        
                        for i, question in enumerate(open_ended_questions[:2]):  # Use first 2 questions
                            # Create realistic distribution: 70% positive, 30% negative (no neutral)
                            # Use submission_count + i to ensure each question gets different sentiment
                            sentiment_choice = (submission_count * 2 + i) % 10
                            
                            if sentiment_choice < 7:  # 70% positive (7/10)
                                response_pool = positive_responses
                            else:  # 30% negative (3/10)
                                response_pool = negative_responses
                            
                            # Select a random response from the chosen pool
                            response_text = random.choice(response_pool)
                            
                            open_ended_answer = EvaluationOpenEndedAnswer(
                                submission_id=submission.submission_id,
                                open_ended_question_id=question.open_ended_question_id,
                                open_ended_answer=response_text
                            )
                            db.add(open_ended_answer)
                        
                        submission_count += 1
                        if submission_count >= 20:  # Limit for testing
                            break
                    if submission_count >= 20:
                        break
                if submission_count >= 20:
                    break
            
            print(f"Created {submission_count} evaluation submissions with answers")
            
            # Commit all changes
            await db.commit()
            print("All test data created successfully!")
            print(f"All users have the password: {PASSWORD}")
            print("You can now login with:")
            print("  - admin / password123")
            print("  - student1 / password123")
            print("  - student2 / password123")
            print("  - faculty1 / password123")
            print("  - faculty2 / password123")
            print("  - faculty3 / password123")
            print("  - depthead1 / password123")
            
        except Exception as e:
            print(f"Error: {e}")
            await db.rollback()
            raise
        
        finally:
        # Explicitly close the engine to release all connections
            await engine.dispose()  # This is the correct way to close the engine

if __name__ == "__main__":
    asyncio.run(setup_test_data())
    