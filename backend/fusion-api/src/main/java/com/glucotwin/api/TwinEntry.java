package com.glucotwin.api;

import jakarta.persistence.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name="twin_entries", indexes=@Index(name="ix_twin_patient_kind",columnList="patientId,kind"))
public class TwinEntry {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(nullable=false) String patientId;
    @Column(nullable=false) String kind;
    @JdbcTypeCode(SqlTypes.LONG32VARCHAR) @Column(nullable=false,updatable=false) String recordJson;
}
