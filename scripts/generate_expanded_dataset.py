import hashlib
import json
import os
import random
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

COURSE_TOPICS = {
    "CS 110": ("computing fundamentals", "weekly logic exercises", "introductory Python scripts", "terminology quizzes"),
    "CS 112": ("Python fundamentals", "programming labs", "loops and recursion assignments", "coding midterm"),
    "CS 211": ("object-oriented design in Java", "inheritance and polymorphism projects", "JUnit testing labs", "OOP coding exams"),
    "CS 262": ("low-level C programming", "pointers and manual memory management", "Valgrind debugging labs", "systems quizzes"),
    "CS 310": ("data structures and Big-O", "trees, heaps, and graph implementations", "algorithmic coding assignments", "runtime analysis exams"),
    "CS 321": ("software engineering lifecycle", "team Agile sprint projects", "UML and architecture deliverables", "design pattern exams"),
    "CS 330": ("formal methods and proofs", "induction, logic, and automata exercises", "DFA/CFG problem sets", "proof-heavy exams"),
    "CS 367": ("computer systems and assembly", "stack frame and x86 labs", "Unix shell and allocator projects", "systems architecture exams"),
    "CS 405": ("computing ethics and AI policy", "case study analyses", "policy debate papers", "scenario essay exams"),
    "CS 450": ("relational database systems", "ER modeling and SQL queries", "normalization and transaction projects", "schema design exams"),
    "CS 451": ("computer graphics pipelines", "3D transformation and shader labs", "OpenGL/raytracing projects", "rendering math exams"),
    "CS 455": ("computer networking protocols", "TCP/UDP socket programming", "Wireshark and routing labs", "protocol analysis exams"),
    "CS 471": ("operating systems internals", "process scheduling and synchronization labs", "virtual memory and file system projects", "concurrency exams"),
    "CS 477": ("mobile app development", "UI layout and navigation labs", "Android/iOS app projects", "lifecycle and state exams"),
    "CS 480": ("artificial intelligence", "search and constraint satisfaction projects", "MDP and Bayesian reasoning labs", "AI problem-solving exams"),
    "CS 483": ("algorithm design and analysis", "dynamic programming problem sets", "NP-completeness proofs", "theoretical algorithm exams"),
    "CS 484": ("data mining and pattern discovery", "clustering and classification pipelines", "feature engineering projects", "model evaluation exams"),
    "CS 487": ("computer and network security", "cryptography and TLS labs", "vulnerability analysis projects", "threat-modeling exams"),
}

POSITIVE_OPENERS = [
    "Lectures on {topic} are super clear and well-paced.",
    "One of the best instructors for {topic} at GMU.",
    "Really appreciated how structured the {topic} modules were.",
    "Explains {topic} step by step with practical examples that stick.",
    "Always welcoming during office hours when students get stuck on {project}.",
]

MIXED_OPENERS = [
    "Solid grasp of {topic}, though lectures move quickly near midterms.",
    "The {project} taught me a lot, even if instructions were a bit dense at first.",
    "Fair instructor overall, but you definitely need to keep up with {lab} every week.",
    "Good explanations on {topic}, though the {exam} was harder than the practice set.",
    "Learned a great deal about {topic}, despite strict grading on edge cases.",
]

NEGATIVE_OPENERS = [
    "Lectures on {topic} felt rushed and mostly read straight from slides.",
    "Struggled with unclear expectations on {project} and slow email replies.",
    "The {exam} tested obscure corner cases that were barely covered in class.",
    "Heavy weekly workload on {lab} with very little partial credit.",
    "Course organization felt scattered, especially around {project} deadlines.",
]

ASPECT_DETAILS = {
    "high": [
        "Grading on {lab} is transparent with helpful rubric feedback, and office hours are genuinely useful.",
        "Attendance isn't strictly policed, yet showing up makes {exam} preparation much easier.",
        "Communication via announcements is prompt and deadlines for {project} are spaced fairly.",
        "The {exam} focuses on conceptual understanding rather than trick questions, and workload feels balanced.",
        "Great mentoring on {project}; questions in lecture are answered patiently without rushing.",
    ],
    "mid": [
        "Grading fairness is reasonable if you follow the rubric closely, though {exam} curves are minimal.",
        "Attendance is tracked through occasional in-class checks, and office hours get busy right before {project} is due.",
        "Assignment workload spikes around {project}, so starting early is essential.",
        "Communication is decent on Piazza/email, though feedback on {lab} can take over a week.",
        "Lecture slides are organized, but expect to do extra reading outside class before the {exam}.",
    ],
    "low": [
        "Grading feels harsh on minor syntax or formatting issues in {lab}, and regrade requests rarely budge.",
        "Attendance is mandatory and strictly enforced, even when lectures are hard to follow.",
        "Office hours are limited and often end early, making debugging {project} frustrating.",
        "The {exam} had steep time pressure and much tougher problems than homework.",
        "Communication was inconsistent when assignment specs for {project} changed mid-week.",
    ],
}

OUTROS = [
    "Overall a rewarding class if you stay organized from week one.",
    "Would recommend to students who want strong hands-on mastery.",
    "Manageable if you start {project} early and review lecture notes weekly.",
    "Overall a mixed experience—great material, demanding pacing.",
    "Take this section if you are comfortable studying independently outside lecture.",
    "Would take again for the clarity and supportive classroom environment.",
]


def load_source_reviews():
    with open(os.path.join(ROOT, "reviews.json"), "r", encoding="utf-8") as f:
        r1 = json.load(f).get("reviews", [])
    with open(os.path.join(ROOT, "new_reviews.json"), "r", encoding="utf-8") as f:
        r2 = json.load(f).get("reviews", [])
    return [(item, "reviews.json") for item in r1] + [(item, "new_reviews.json") for item in r2]


def clamp_star(val):
    return round(max(1.0, min(5.0, val)), 1)


def pick_rating(rng, base_stars, bucket):
    if bucket == "high":
        raw = base_stars + rng.uniform(-0.4, 0.5)
    elif bucket == "mid":
        raw = base_stars + rng.uniform(-0.9, 0.7)
    else:
        raw = min(base_stars, 3.1) + rng.uniform(-1.6, 0.4)
    # Snap nicely to realistic half/tenth star distribution
    return clamp_star(raw)


def main():
    source_rows = load_source_reviews()
    # Deterministic counts between 5 and 15 summing around ~1,300 across 130 professors (avg 10)
    review_counts_pattern = [8, 10, 12, 9, 11, 7, 13, 10, 9, 11, 6, 14, 10, 8, 12, 5, 15, 10]

    expanded_reviews = []
    directory = []
    rev_seq = 1

    start_date = date(2023, 9, 1)
    span_days = (date(2026, 11, 25) - start_date).days

    for prof_idx, (orig, orig_file) in enumerate(source_rows):
        prof_id = f"prof_{prof_idx + 1:03d}"
        prof_name = orig["professor"].strip()
        subject = orig["subject"].strip()
        course_num, _, course_name = subject.partition(" - ")
        course_num = course_num.strip()
        course_name = course_name.strip() or subject
        base_stars = float(orig["stars"])

        seed = int(hashlib.sha256(prof_name.encode("utf-8")).hexdigest()[:8], 16)
        rng = random.Random(seed)

        topic, lab, project, exam = COURSE_TOPICS.get(
            course_num,
            ("core CS concepts", "weekly labs", "programming projects", "course exams"),
        )

        directory.append(
            {
                "professorId": prof_id,
                "professorName": prof_name,
                "courseNumber": course_num,
                "courseName": course_name,
                "subject": subject,
                "department": "Computer Science",
                "university": "George Mason University",
            }
        )

        # Preserve the original review as the first review for this professor
        orig_text = orig["review"].strip()
        if not orig_text.startswith("[Synthetic"):
            orig_text = f"[Synthetic demo review] {orig_text}"

        orig_days = rng.randint(180, span_days)
        expanded_reviews.append(
            {
                "reviewId": f"rev_{rev_seq:04d}",
                "professorId": prof_id,
                "professorName": prof_name,
                "courseNumber": course_num,
                "courseName": course_name,
                "subject": subject,
                "department": "Computer Science",
                "university": "George Mason University",
                "reviewerId": f"student_{rng.randint(1000, 9999)}",
                "stars": clamp_star(base_stars),
                "review": orig_text,
                "reviewDate": (start_date + timedelta(days=orig_days)).isoformat(),
                "isSynthetic": True,
                "sourceDataset": orig_file,
            }
        )
        rev_seq += 1

        target_total = review_counts_pattern[prof_idx % len(review_counts_pattern)]
        used_sentences = set()

        for j in range(target_total - 1):
            # Mix positive, mixed, and negative reviews realistic to professor's baseline rating
            roll = rng.random()
            if base_stars >= 4.4:
                bucket = "high" if roll < 0.72 else ("mid" if roll < 0.92 else "low")
            elif base_stars >= 3.4:
                bucket = "high" if roll < 0.38 else ("mid" if roll < 0.80 else "low")
            else:
                bucket = "high" if roll < 0.15 else ("mid" if roll < 0.50 else "low")

            if bucket == "high":
                opener = rng.choice(POSITIVE_OPENERS)
            elif bucket == "mid":
                opener = rng.choice(MIXED_OPENERS)
            else:
                opener = rng.choice(NEGATIVE_OPENERS)

            detail = rng.choice(ASPECT_DETAILS[bucket])
            outro = rng.choice(OUTROS)

            body = f"{opener} {detail} {outro}".format(
                topic=topic, lab=lab, project=project, exam=exam
            )
            # Ensure uniqueness per professor
            if body in used_sentences:
                alt_detail = ASPECT_DETAILS[bucket][(j + 2) % len(ASPECT_DETAILS[bucket])]
                body = f"{opener} {alt_detail} {outro}".format(
                    topic=topic, lab=lab, project=project, exam=exam
                )
            used_sentences.add(body)

            stars = pick_rating(rng, base_stars, bucket)
            rev_date = (start_date + timedelta(days=rng.randint(0, span_days))).isoformat()

            expanded_reviews.append(
                {
                    "reviewId": f"rev_{rev_seq:04d}",
                    "professorId": prof_id,
                    "professorName": prof_name,
                    "courseNumber": course_num,
                    "courseName": course_name,
                    "subject": subject,
                    "department": "Computer Science",
                    "university": "George Mason University",
                    "reviewerId": f"student_{rng.randint(1000, 9999)}",
                    "stars": stars,
                    "review": f"[Synthetic demo review] {body}",
                    "reviewDate": rev_date,
                    "isSynthetic": True,
                    "sourceDataset": "expanded_synthetic",
                }
            )
            rev_seq += 1

    os.makedirs(os.path.join(ROOT, "data"), exist_ok=True)
    out_reviews_path = os.path.join(ROOT, "data", "expanded_reviews.json")
    out_dir_path = os.path.join(ROOT, "data", "professors_directory.json")

    with open(out_reviews_path, "w", encoding="utf-8") as f:
        json.dump(
            {
                "metadata": {
                    "description": "Synthetic demonstration dataset for GMU CS Rate My Professor",
                    "isSynthetic": True,
                    "totalProfessors": len(directory),
                    "totalReviews": len(expanded_reviews),
                    "coursesCount": len({d["courseNumber"] for d in directory}),
                },
                "reviews": expanded_reviews,
            },
            f,
            indent=2,
        )

    with open(out_dir_path, "w", encoding="utf-8") as f:
        json.dump({"professors": directory}, f, indent=2)

    counts_per_prof = {}
    for r in expanded_reviews:
        counts_per_prof[r["professorId"]] = counts_per_prof.get(r["professorId"], 0) + 1

    print(f"Generated {len(expanded_reviews)} reviews across {len(directory)} professors.")
    print(f"Min reviews/prof: {min(counts_per_prof.values())}, Max reviews/prof: {max(counts_per_prof.values())}")
    stars_list = [r["stars"] for r in expanded_reviews]
    print(f"Star range: {min(stars_list)} - {max(stars_list)}")


if __name__ == "__main__":
    main()
